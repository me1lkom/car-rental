import { test, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { db } from './helpers/db.js';
import { createTestUser, createTestCar, createTestAccessCookie } from './helpers/test-data.js';

const api = request(process.env.API_BASE_URL);
const users = {};
const cookies = {};
const cars = [];
const content = { rating: 5, comment: 'Отличная машина для поездок' };
const reason = { reason_code: 'personal_data', reason: 'Удалите телефон' };
const get = (path, role = 'client') => api.get(path).set('Cookie', cookies[role]);
const post = (rental_id, role = 'client', changes = {}) => api.post('/reviews')
    .set('Cookie', cookies[role]).send({ rental_id, ...content, ...changes });
const patch = (id, path, version, changes = {}, role = 'manager') =>
    api.patch('/reviews/' + id + path).set('Cookie', cookies[role]).send({ version, ...changes });

beforeAll(async () => {
    for (const role of ['client', 'other', 'manager', 'admin']) {
        users[role] = (await createTestUser(role === 'other' ? 'client' : role)).user_id;
        cookies[role] = await createTestAccessCookie(users[role]);
    }
});

afterAll(async () => {
    try {
        const ids = Object.values(users);
        await db.query("DELETE FROM audit_logs WHERE entity_type = 'review' AND actor_id = ANY($1)", [ids]);
        for (const table of ['reviews', 'payments']) {
            await db.query(`DELETE FROM ${table} WHERE rental_id IN
                (SELECT rental_id FROM rentals WHERE car_id = ANY($1))`, [cars]);
        }
        await db.query('DELETE FROM rentals WHERE car_id = ANY($1)', [cars]);
        await db.query('DELETE FROM cars WHERE car_id = ANY($1)', [cars]);
        await db.query('DELETE FROM refresh_sessions WHERE user_id = ANY($1)', [ids]);
        await db.query('DELETE FROM users WHERE user_id = ANY($1)', [ids]);
    } finally {
        await db.end();
    }
});

async function rental(role = 'client', status = 'completed', car) {
    if (!car) {
        car = (await createTestCar()).car_id;
        cars.push(car);
    }
    const { rows } = await db.query(`
        INSERT INTO rentals (user_id, car_id, start_date, end_date, total_price, status_id)
        SELECT $1, $2, '2022-12-31', '2023-01-02', 9000, status_id FROM rental_statuses WHERE code = $3
        RETURNING rental_id
    `, [users[role], car, status]);
    const id = rows[0].rental_id;
    await db.query("INSERT INTO payments (rental_id,amount,status) VALUES ($1,9000,'succeeded')", [id]);
    return { id, car };
}

test('Валидация, чужая и незавершённая аренда, приватность', async () => {
    const { id } = await rental();
    await api.post('/reviews').send({ rental_id: id, ...content }).expect(401);
    await post(id, 'other').expect(404);
    await post((await rental('client', 'active')).id).expect(409);
    for (const data of [{ rating: 0 }, { rating: 6 }, { rating: 2.5 }, { comment: ' 123456789 ' },
        { comment: 'а'.repeat(1001) }, { user_id: 1 }, { status: 'published' }]) {
        await post(id, 'client', data).expect(400);
    }
    const review = (await post(id, 'client', { comment: 'а'.repeat(1000) }).expect(201)).body;
    await get('/reviews/' + review.review_id, 'other').expect(404);
    await get('/reviews/' + review.review_id + '/history').expect(403);
    await get('/reviews').expect(403);
    await get('/reviews/my?user_id=1').expect(400);
    await patch(review.review_id, '/publish', 1, {}, 'client').expect(403);
    await patch(review.review_id, '', 1, content, 'client').expect(409);
    await api.delete('/reviews/' + review.review_id).set('Cookie', cookies.client).expect(404);
});

test('Модерация, видимость, запрет правок аренды, история и устаревшие версии', async () => {
    const { id, car } = await rental();
    const publicPath = '/cars/' + car + '/reviews';
    const own = '/rentals/' + id;
    const move = () => api.patch(own + '/admin').set('Cookie', cookies.admin)
        .send({ start_date: '2022-12-30', end_date: '2023-01-01', reason: 'Правка дат' }).expect(409);
    expect((await get(own).expect(200)).body).toMatchObject({ can_review: true, review: null });
    const v = (await post(id).expect(201)).body.review_id;
    await move();
    expect((await api.get(publicPath).expect(200)).body.items).toEqual([]);
    const queue = await get('/reviews', 'manager').query({ status: 'pending', rental_id: id }).expect(200);
    expect(queue.body.items[0]).toMatchObject({ review_id: v, version: 1, author: { user_id: users.client } });
    await patch(v, '/reject', 1, { reason: 'Нет кода' }).expect(400);
    await patch(v, '/reject', 1, { reason_code: 'spam' }).expect(400);
    await patch(v, '/reject', 1, reason).expect(200);
    await move();
    const summary = (await get('/rentals/my?rental_id=' + id).expect(200)).body.items[0];
    expect(summary).toMatchObject({ can_review: false, review: { status: 'rejected', can_edit: true } });
    const rejected = await get('/reviews/my?status=rejected').expect(200);
    expect(rejected.body.items[0]).toMatchObject({ ...reason, version: 2, can_edit: true });
    const corrected = { rating: 1, comment: '1234567890' };
    await patch(v, '', 2, corrected, 'other').expect(404);
    await patch(v, '', 2, content, 'client').expect(400);
    const sent = await patch(v, '', 2, corrected, 'client').expect(200);
    expect(sent.body).toMatchObject({ status: 'pending', reason: null, reason_code: null, version: 3 });
    await patch(v, '/publish', 1).expect(409);
    const published = await patch(v, '/publish', 3).expect(200);
    await move();
    await patch(v, '', 4, content, 'client').expect(409);
    const page = await api.get(publicPath + '?rating=1&sort=oldest').expect(200);
    expect(page.body.items).toEqual([{ review_id: v, ...corrected, author: { name: 'Test' },
        rental: { month: 12, year: 2022, duration_days: 3 }, published_at: published.body.published_at }]);
    expect((await api.get('/cars/' + car)).body).toMatchObject({ reviews_count: 1, average_rating: 1 });
    await patch(v, '/hide', 4, reason).expect(200);
    await move();
    await patch(v, '', 5, content, 'client').expect(409);
    expect((await api.get(publicPath)).body.items).toEqual([]);
    expect((await api.get('/cars/' + car)).body).toMatchObject({ reviews_count: 0, average_rating: null });
    await patch(v, '/restore', 5).expect(403);
    const restored = await patch(v, '/restore', 5, {}, 'admin').expect(200);
    expect(restored.body).toMatchObject({ published_at: published.body.published_at, reason: null });
    const history = await get('/reviews/' + v + '/history', 'manager').expect(200);
    expect(history.body.items.map(e => e.action)).toEqual(['review.restored', 'review.hidden',
        'review.published', 'review.resubmitted', 'review.rejected', 'review.created']);
    const log = await get('/audit', 'admin').query({ entity_type: 'review', entity_id: v }).expect(200);
    expect(log.body.items[3].metadata.comment_changed).toBe(true);
    for (const text of [content.comment, corrected.comment]) expect(JSON.stringify(log.body)).not.toContain(text);
});

test.each(['manager', 'admin'])('Сотрудник %s не может модерировать свой отзыв', async role => {
    const { id } = await rental(role);
    const v = (await post(id, role).expect(201)).body.review_id;
    await patch(v, '/publish', 1, {}, role).expect(403);
    await patch(v, '/reject', 1, reason, role).expect(403);
    await patch(v, '/publish', 1, {}, role === 'admin' ? 'manager' : 'admin').expect(200);
    await patch(v, '/hide', 2, reason, role).expect(403);
});

test('Повторная аренда, рейтинг, пагинация и удалённая машина', async () => {
    const { id, car } = await rental();
    const second = await rental('client', 'completed', car);
    for (const [rentalId, rating] of [[id, 4], [second.id, 5]]) {
        const v = (await post(rentalId, 'client', { rating }).expect(201)).body.review_id;
        await patch(v, '/publish', 1).expect(200);
    }
    const catalog = await api.get('/cars?car_id=' + car).expect(200);
    expect(catalog.body.items[0]).toMatchObject({ reviews_count: 2, average_rating: 4.5 });
    const path = '/cars/' + car + '/reviews';
    const page = (await api.get(path + '?sort=rating_asc&limit=1').expect(200)).body;
    expect(page.pagination).toMatchObject({ total: 2, has_more: true });
    expect(page.items[0].rating).toBe(4);
    await db.query('UPDATE cars SET deleted_at = now() WHERE car_id = $1', [car]);
    await api.get(path).expect(404);
    await post((await rental('client', 'completed', car)).id).expect(201);
    await db.query('UPDATE cars SET deleted_at = NULL WHERE car_id = $1', [car]);
    expect((await api.get(path)).body.items).toHaveLength(2);
});

test('Параллельное создание и конфликтующие решения', async () => {
    const { id } = await rental();
    const results = await Promise.all([post(id), post(id)]);
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
    const v = results.find(r => r.status === 201).body.review_id;
    const decisions = await Promise.all([patch(v, '/publish', 1), patch(v, '/reject', 1, reason, 'admin')]);
    expect(decisions.map(r => r.status).sort()).toEqual([200, 409]);
});

test('Сбой аудита откатывает публикацию', async () => {
    const { id } = await rental();
    const v = (await post(id).expect(201)).body.review_id;
    await db.query(`ALTER TABLE audit_logs ADD CONSTRAINT test_review_failure
        CHECK (action <> 'review.published' OR entity_id <> ${Number(v)}) NOT VALID`);
    try {
        await patch(v, '/publish', 1).expect(500);
        expect((await get('/reviews/' + v)).body).toMatchObject({ status: 'pending', version: 1 });
    } finally {
        await db.query('ALTER TABLE audit_logs DROP CONSTRAINT test_review_failure');
    }
});

test('Правка дат ждёт завершения создания отзыва и проверяет его после блокировки', async () => {
    const { id } = await rental();
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await client.query('SELECT rental_id FROM rentals WHERE rental_id = $1 FOR UPDATE', [id]);
        // Эмулируем ещё не завершённую транзакцию создания, пока API пытается сдвинуть даты.
        await client.query('INSERT INTO reviews (rental_id, rating, comment) VALUES ($1, 5, $2)', [id, content.comment]);
        const move = api.patch('/rentals/' + id + '/admin').set('Cookie', cookies.admin)
            .send({ start_date: '2023-02-01', end_date: '2023-02-03', reason: 'Корректировка' })
            .then(r => r.status);
        await expect.poll(async () => {
            const result = await client.query(`SELECT EXISTS (
                SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))
            ) AS waiting`);
            return result.rows[0].waiting;
        }, { timeout: 2500 }).toBe(true);
        await client.query('COMMIT');
        expect(await move).toBe(409);
        expect((await get('/rentals/' + id)).body.start_date).toBe('2022-12-31');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
});

test('Блокировка автора сохраняет опубликованный отзыв и исключает новые отправки', async () => {
    const { id, car } = await rental('other');
    const second = await rental('other');
    const v = (await post(id, 'other').expect(201)).body.review_id;
    await patch(v, '/publish', 1).expect(200);
    await db.query('UPDATE users SET blocked_at = now() WHERE user_id = $1', [users.other]);
    try {
        await post(second.id, 'other').expect(401);
        expect((await api.get('/cars/' + car + '/reviews')).body.items).toHaveLength(1);
    } finally {
        await db.query('UPDATE users SET blocked_at = NULL WHERE user_id = $1', [users.other]);
    }
});

test('OpenAPI содержит весь контракт отзывов и поля каталога', async () => {
    const { paths, components } = (await api.get('/openapi.json').expect(200)).body;
    for (const action of ['publish','reject','hide','restore']) {
        const body = paths['/reviews/{id}/' + action].patch.requestBody.content['application/json'].schema;
        expect(body.required).toContain('version');
    }
    expect(paths['/cars/{id}/reviews'].get.security).toBeUndefined();
    expect(components.schemas.Review.properties.comment.maxLength).toBe(1000);
    expect(components.schemas.Car.properties.average_rating.nullable).toBe(true);
    expect(components.schemas.Rental.properties.can_review.type).toBe('boolean');
});
