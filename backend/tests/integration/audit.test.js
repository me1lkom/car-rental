import { describe, test, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { db } from './helpers/db.js';
import { createTestUser, createTestCar, createTestAccessCookie } from './helpers/test-data.js';

const api = request(process.env.API_BASE_URL);
const cookies = {};
const users = [];
const cars = [];

beforeAll(async () => {
    for (const role of ['admin', 'manager', 'client']) {
        const { user_id } = await createTestUser(role);
        users.push(user_id);
        cookies[role] = await createTestAccessCookie(user_id);
    }
});

afterAll(async () => {
    try {
        await db.query('DELETE FROM payments WHERE rental_id IN (SELECT rental_id FROM rentals WHERE car_id = ANY($1))', [cars]);
        await db.query('DELETE FROM rentals WHERE car_id = ANY($1)', [cars]);
        await db.query('DELETE FROM cars WHERE car_id = ANY($1)', [cars]);
        await db.query('DELETE FROM refresh_sessions WHERE user_id = ANY($1)', [users]);
        await db.query('DELETE FROM users WHERE user_id = ANY($1)', [users]);
    } finally {
        await db.end();
    }
});

async function book() {
    const { car_id } = await createTestCar();
    cars.push(car_id);
    const date = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    return api.post('/rentals').set('Cookie', cookies.client)
        .send({ car_id, start_date: date, end_date: date }).expect(201);
}

describe('Журнал аудита', () => {
    test('Администратор видит событие по request_id, менеджер видит только историю', async () => {
        const created = await book();
        const id = created.body.rental_id;
        const path = '/rentals/' + id;
        const request_id = created.headers['x-request-id'];
        expect(request_id).toBeTruthy();
        const list = await api.get('/audit').set('Cookie', cookies.admin)
            .query({ request_id, entity_type: 'rental', entity_id: id, actor_id: users[2] }).expect(200);
        expect(list.body.items).toHaveLength(1);
        const entry = list.body.items[0];
        expect(entry).toMatchObject({ action: 'rental.created', actor_role: 'client', request_id });
        await api.get('/audit/' + entry.log_id).set('Cookie', cookies.admin).expect(200);
        await api.get('/audit').set('Cookie', cookies.manager).expect(403);
        await api.get('/audit/' + entry.log_id).set('Cookie', cookies.manager).expect(403);
        await api.get(path + '/history').set('Cookie', cookies.client).expect(403);
        await api.patch(path + '/cancel').set('Cookie', cookies.manager).expect(400);
        await api.patch(path + '/cancel').set('Cookie', cookies.manager)
            .send({ reason: 'По запросу клиента' }).expect(200);
        const result = await api.get(path + '/history?limit=1').set('Cookie', cookies.manager).expect(200);
        expect(result.body.pagination).toMatchObject({ total: 2, has_more: true });
        expect(result.body.items[0]).toEqual({
            action: 'rental.cancelled', actor: { role: 'manager', name: expect.any(String) },
            created_at: expect.any(String), reason: 'По запросу клиента',
            old_values: { status: 'pending_payment' }, new_values: { status: 'cancelled' }
        });
    });

    test('Ошибка INSERT в журнал откатывает изменение аренды', async () => {
        const id = (await book()).body.rental_id;
        // Ограничение относится только к одной тестовой аренде в отдельной БД.
        await db.query(`ALTER TABLE audit_logs ADD CONSTRAINT test_audit_failure
            CHECK (action <> 'rental.cancelled' OR entity_id <> ${Number(id)}) NOT VALID`);
        try {
            await api.patch('/rentals/' + id + '/cancel').set('Cookie', cookies.admin)
                .send({ reason: 'Тест ошибки аудита' }).expect(500);
            const current = await api.get('/rentals/' + id).set('Cookie', cookies.client).expect(200);
            expect(current.body.status_code).toBe('pending_payment');
            const history = await api.get('/rentals/' + id + '/history').set('Cookie', cookies.admin).expect(200);
            expect(history.body.items.map(e => e.action)).toEqual(['rental.created']);
        } finally {
            await db.query('ALTER TABLE audit_logs DROP CONSTRAINT test_audit_failure');
        }
    });
});

test('Изменение машины сохраняет только разницу, повторная запись не создаёт событие', async () => {
    const { car_id } = await createTestCar();
    cars.push(car_id);
    const path = '/cars/' + car_id;
    const update = () => api.patch(path).set('Cookie', cookies.manager)
        .send({ price_per_day: 4500, status: 'available', reason: 'Новый тариф' });
    await update().expect(200);
    await update().expect(200);
    await api.delete(path).set('Cookie', cookies.admin).expect(400);
    const log = await api.get('/audit').set('Cookie', cookies.admin)
        .query({ entity_type: 'car', entity_id: car_id }).expect(200);
    expect(log.body.items).toHaveLength(1);
    expect(log.body.items[0].old_values).toEqual({ price_per_day: 3000 });
    expect(log.body.items[0].new_values).toEqual({ price_per_day: 4500 });
});

test('Контакты и пароли не попадают в журнал, блокировка требует причину', async () => {
    const user = await createTestUser('client');
    users.push(user.user_id);
    const path = '/users/' + user.user_id;
    const cookie = await createTestAccessCookie(user.user_id);
    const email = 'audit-' + user.user_id + '@example.com';
    await api.patch(path).set('Cookie', cookie).send({ email }).expect(200);
    await api.patch(path + '/password').set('Cookie', cookie)
        .send({ currentPassword: user.password, newPassword: 'new-password-123!' }).expect(204);
    await api.patch(path + '/block').set('Cookie', cookies.admin).expect(400);
    await api.patch(path + '/block').set('Cookie', cookies.admin).send({ reason: 'Тест' }).expect(200);
    await api.patch(path + '/unblock').set('Cookie', cookies.admin).expect(200);
    const log = await api.get('/audit').set('Cookie', cookies.admin)
        .query({ entity_type: 'user', entity_id: user.user_id }).expect(200);
    expect(log.body.items.map(e => e.action)).toEqual([
        'user.unblocked', 'user.blocked', 'user.password_changed', 'user.contacts_changed'
    ]);
    for (const secret of [email, user.email, user.phone, user.password, 'new-password-123!', 'password_hash']) {
        expect(JSON.stringify(log.body)).not.toContain(secret);
    }
});

test('Изменения тарифа услуги связаны общим request_id', async () => {
    const created = await api.post('/extras').set('Cookie', cookies.admin)
        .send({ code: 'test_' + Date.now(), name: 'Тест', price: 250, pricing_type: 'fixed' }).expect(201);
    const id = created.body.extra_id;
    try {
        const result = await api.patch('/extras/' + id).set('Cookie', cookies.manager)
            .send({ price: 300, pricing_type: 'per_day' }).expect(200);
        const audit = await api.get('/audit').set('Cookie', cookies.admin)
            .query({ request_id: result.headers['x-request-id'] }).expect(200);
        expect(audit.body.items.map(e => e.action).sort()).toEqual(['extra.price_changed', 'extra.pricing_changed']);
    } finally {
        await db.query('DELETE FROM extras WHERE extra_id = $1', [id]);
    }
});

test('Отказ записи rental.paid откатывает обе таблицы и позволяет повторить webhook', async () => {
    const id = (await book()).body.rental_id;
    const payment = await api.post('/payments').set('Cookie', cookies.client)
        .send({ rental_id: id }).expect(201);
    const { payment_id, external_payment_id } = payment.body;
    const webhook = () => request('http://payment:3002').post('/webhooks/yookassa').send({
        type: 'notification', event: 'payment.succeeded',
        object: { id: external_payment_id, status: 'succeeded' }
    });
    await db.query(`ALTER TABLE audit_logs ADD CONSTRAINT test_callback_failure
        CHECK (action <> 'rental.paid' OR entity_id <> ${Number(id)}) NOT VALID`);
    try {
        await webhook().expect(502);
        const state = await db.query(`
            SELECT p.status, rs.code FROM payments p JOIN rentals r USING (rental_id)
            JOIN rental_statuses rs ON rs.status_id = r.status_id WHERE payment_id = $1
        `, [payment_id]);
        expect(state.rows[0]).toEqual({ status: 'pending', code: 'payment_in_progress' });
        const log = await db.query("SELECT 1 FROM audit_logs WHERE entity_id = $1 AND action = 'payment.succeeded'", [payment_id]);
        expect(log.rowCount).toBe(0);
    } finally {
        await db.query('ALTER TABLE audit_logs DROP CONSTRAINT test_callback_failure');
    }
    await webhook().expect(200);
    const result = await api.get('/rentals/' + id + '/history').set('Cookie', cookies.manager).expect(200);
    expect(result.body.items[0].action).toBe('rental.paid');
    expect(JSON.stringify(result.body)).not.toContain('payment_id');
    expect(JSON.stringify(result.body)).not.toContain('request_id');
});
