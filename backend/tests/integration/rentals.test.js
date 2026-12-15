import { describe, test, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

import { db } from './helpers/db.js';
import {
    createTestUser,
    createTestCar,
    createTestAccessCookie
} from './helpers/test-data.js';

const BASE_URL = process.env.API_BASE_URL;

if (!BASE_URL) {
    throw new Error('API_BASE_URL is required');
}

let userId;
let clientCookie;

let adminId;
let adminCookie;
let managerId;
let managerCookie;

const createdCarIds = [];

function dateInDays(days) {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

async function prepareCar() {
    const car = await createTestCar();
    createdCarIds.push(car.car_id);
    return car;
}

async function prepareRental(carId, startDays, endDays, status = 'pending', ownerId = userId) {
    const result = await db.query(`
        INSERT INTO rentals (
            user_id,
            car_id,
            start_date,
            end_date,
            total_price,
            status_id
        )
        VALUES (
            $1, $2, $3, $4, $5,
            (SELECT status_id FROM rental_statuses WHERE code = $6)
        )
        RETURNING rental_id
    `, [
        ownerId,
        carId,
        dateInDays(startDays),
        dateInDays(endDays),
        (endDays - startDays + 1) * 3000,
        status
    ]);

    return result.rows[0].rental_id;
}


beforeAll(async () => {
    const user = await createTestUser('client');

    userId = user.user_id;
    clientCookie = await createTestAccessCookie(userId);

    const admin = await createTestUser('admin');

    adminId = admin.user_id;
    adminCookie = await createTestAccessCookie(adminId);

    const manager = await createTestUser('manager');
    managerId = manager.user_id;
    managerCookie = await createTestAccessCookie(managerId);
});

afterAll(async () => {
    try {
        if (createdCarIds.length > 0) {
            await db.query(
                'DELETE FROM payments WHERE rental_id IN (SELECT rental_id FROM rentals WHERE car_id = ANY($1::int[]))',
                [createdCarIds]
            );

            await db.query(
                'DELETE FROM rentals WHERE car_id = ANY($1::int[])',
                [createdCarIds]
            );

            await db.query(
                'DELETE FROM cars WHERE car_id = ANY($1::int[])',
                [createdCarIds]
            );
        }

        for (const id of [userId, adminId, managerId]) {
            if (id === undefined) continue;

            await db.query(
                'DELETE FROM refresh_sessions WHERE user_id = $1',
                [id]
            );

            await db.query(
                'DELETE FROM users WHERE user_id = $1',
                [id]
            );
        }
    } finally {
        await db.end();
    }
});

describe('POST /rentals', () => {

    test('Успешное создание аренды', async () => {
        const car = await prepareCar();

        const response = await request(BASE_URL)
            .post('/rentals')
            .set('Cookie', clientCookie)
            .send({
                car_id: car.car_id,
                start_date: dateInDays(30),
                end_date: dateInDays(32)
            });

        expect(response.status).toBe(201);
        expect(response.body.rental_id).toBeDefined();
        expect(response.body.total_price).toBe(9000);
        expect(response.body.extras).toEqual([]);

        const result = await db.query(`
            SELECT
                r.user_id,
                r.car_id,
                r.total_price,
                rs.code AS status
            FROM rentals r
            JOIN rental_statuses rs
                ON r.status_id = rs.status_id
            WHERE r.rental_id = $1
        `, [response.body.rental_id]);

        expect(result.rows).toHaveLength(1);

        const rental = result.rows[0];

        expect(rental.user_id).toBe(userId);
        expect(rental.car_id).toBe(car.car_id);
        expect(rental.total_price).toBe(9000);
        expect(rental.status).toBe('pending_payment');
    });

    test('Конфликт дат аренды — 409', async () => {
        const car = await prepareCar();

        const rental = {
            car_id: car.car_id,
            start_date: dateInDays(30),
            end_date: dateInDays(32)
        };

        const first = await request(BASE_URL)
            .post('/rentals')
            .set('Cookie', clientCookie)
            .send(rental);

        expect(first.status).toBe(201);

        const second = await request(BASE_URL)
            .post('/rentals')
            .set('Cookie', clientCookie)
            .send(rental);

        expect(second.status).toBe(409);
        expect(second.body.error).toBe('Selected dates are unavailable');

        const result = await db.query(
            'SELECT COUNT(*)::int AS total FROM rentals WHERE car_id = $1',
            [car.car_id]
        );

        expect(result.rows[0].total).toBe(1);
    });

    test('Автомобиль недоступен — 409', async () => {
        const car = await prepareCar();

        await db.query(
            "UPDATE cars SET status = 'maintenance' WHERE car_id = $1",
            [car.car_id]
        );

        const response = await request(BASE_URL)
            .post('/rentals')
            .set('Cookie', clientCookie)
            .send({
                car_id: car.car_id,
                start_date: dateInDays(30),
                end_date: dateInDays(32)
            });

        expect(response.status).toBe(409);
        expect(response.body.error).toBe('Car unavailable');
    });

    test('Некорректный диапазон дат — 400', async () => {
        const car = await prepareCar();

        const response = await request(BASE_URL)
            .post('/rentals')
            .set('Cookie', clientCookie)
            .send({
                car_id: car.car_id,
                start_date: dateInDays(32),
                end_date: dateInDays(30)
            });

        expect(response.status).toBe(400);
        expect(response.body.error).toBe('Invalid rental data');

        const result = await db.query(
            'SELECT COUNT(*)::int AS total FROM rentals WHERE car_id = $1',
            [car.car_id]
        );

        expect(result.rows[0].total).toBe(0);
    });

    test('Несуществующий автомобиль — 404', async () => {
        const result = await db.query(
            'SELECT COALESCE(MAX(car_id), 0) + 1000 AS id FROM cars'
        );

        const nonexistentCarId = result.rows[0].id;

        const response = await request(BASE_URL)
            .post('/rentals')
            .set('Cookie', clientCookie)
            .send({
                car_id: nonexistentCarId,
                start_date: dateInDays(30),
                end_date: dateInDays(32)
            });

        expect(response.status).toBe(404);
        expect(response.body.error).toBe('Car not found');
    });

});

describe('Дополнительные услуги аренды', () => {
    let ids;

    beforeAll(async () => {
        const { rows } = await db.query('SELECT code, extra_id FROM extras');
        ids = Object.fromEntries(rows.map(row => [row.code, row.extra_id]));
    });

    function book(car, codes, fields = {}) {
        return request(BASE_URL)
            .post('/rentals')
            .set('Cookie', clientCookie)
            .send({
                car_id: car.car_id,
                start_date: dateInDays(30),
                end_date: dateInDays(32),
                extras: codes.map(code => ids[code]),
                ...fields
            });
    }

    test.each([
        [[], 9000],
        [['child_seat'], 9900],
        [['additional_driver'], 10000],
        [['child_seat', 'additional_driver', 'booster'], 11500]
    ])('Расчёт стоимости с услугами %j', async (codes, total) => {
        const car = await prepareCar();
        const { body } = await book(car, codes, {
            total_price: 1,
            delivery_address: 'Лишний адрес',
            delivery_time: '10:00',
            return_address: 'Лишний адрес',
            return_time: '11:00'
        }).expect(201);

        expect(body).toMatchObject({
            total_price: total,
            delivery_address: null, delivery_time: null,
            return_address: null, return_time: null
        });
        expect(body.extras.map(e => e.code).sort()).toEqual([...codes].sort());
        const { rows } = await db.query(`
            SELECT total_price, count(re.extra_id)::int AS count
            FROM rentals r LEFT JOIN rental_extras re USING (rental_id)
            WHERE r.rental_id = $1 GROUP BY r.rental_id
        `, [body.rental_id]);
        expect(rows).toEqual([{ total_price: total, count: codes.length }]);
    });

    test('Доставка и возврат в карточке и обоих списках аренд', async () => {
        const car = await prepareCar();
        const { body } = await book(car, ['delivery', 'return_delivery'], {
            delivery_address: '  Адрес 1 ', delivery_time: '09:15',
            return_address: 'Адрес 2', return_time: '19:30'
        }).expect(201);

        const expected = {
            rental_id: body.rental_id, total_price: 19000,
            delivery_address: 'Адрес 1', delivery_time: '09:15:00',
            return_address: 'Адрес 2', return_time: '19:30:00',
            extras: [
                { extra_id: ids.delivery, code: 'delivery', name: expect.any(String), price: 5000, pricing_type: 'fixed' },
                { extra_id: ids.return_delivery, code: 'return_delivery', name: expect.any(String), price: 5000, pricing_type: 'fixed' }
            ]
        };
        expect(body).toMatchObject(expected);

        const detail = await request(BASE_URL).get('/rentals/' + body.rental_id)
            .set('Cookie', clientCookie).expect(200);
        expect(detail.body).toMatchObject(expected);

        for (const [path, cookie] of [['/rentals', adminCookie], ['/rentals/my', clientCookie]]) {
            const list = await request(BASE_URL).get(path).set('Cookie', cookie)
                .query({ car_id: car.car_id, limit: 1 }).expect(200);
            expect(list.body.items).toMatchObject([expected]);
            expect(list.body.pagination).toMatchObject({ total: 1, limit: 1, has_more: false });
        }
    });

    test.each([
        [['booster', 'booster'], {}, 400],
        [[], { extras: [2147483647] }, 404],
        [['delivery'], { delivery_address: 'Адрес' }, 400],
        [['delivery'], { delivery_time: '09:00' }, 400],
        [['return_delivery'], { return_address: 'Адрес' }, 400],
        [['return_delivery'], { return_time: '09:00' }, 400]
    ])('Отказ без записи аренды %j %j', async (codes, fields, status) => {
        const car = await prepareCar();
        await book(car, codes, fields).expect(status);
        const result = await db.query('SELECT 1 FROM rentals WHERE car_id = $1', [car.car_id]);
        expect(result.rowCount).toBe(0);
    });

    test.each(['admin', 'manager'])('Перенос через /%s сохраняет оплату и услуги', async role => {
        const car = await prepareCar();
        const { body } = await book(car, ['child_seat', 'additional_driver']).expect(201);
        const id = body.rental_id;
        const dates = { start_date: dateInDays(35), end_date: dateInDays(37) };
        await editRental(id, role, dates).expect(409);
        await db.query(`
            UPDATE rentals SET status_id = (SELECT status_id FROM rental_statuses WHERE code = 'pending'),
                hold_expires_at = NULL WHERE rental_id = $1
        `, [id]);
        await recordPayment(id);
        await db.query('UPDATE cars SET price_per_day = 4500 WHERE car_id = $1', [car.car_id]);

        const result = await editRental(id, role, dates).expect(200);
        expect(result.body.rental).toMatchObject({ ...dates, total_price: 10900 });
        const detail = await request(BASE_URL).get('/rentals/' + id).set('Cookie', clientCookie).expect(200);
        expect(detail.body.extras).toEqual(body.extras);
        expect(detail.body.total_price).toBe(10900);
    });
});

function editRental(id, role, data) {
    return request(BASE_URL).patch('/rentals/' + id + '/' + role)
        .set('Cookie', role === 'admin' ? adminCookie : managerCookie)
        .send({ reason: 'Перенос по заявке', ...data });
}

async function recordPayment(id, difference = 0) {
    await db.query(`
        INSERT INTO payments (rental_id, amount, status, paid_at)
        SELECT rental_id, total_price + $2, 'succeeded', NOW()
        FROM rentals WHERE rental_id = $1
    `, [id, difference]);
}

describe('Ограничения редактирования аренды', () => {
    const move = (start) => ({ start_date: dateInDays(start), end_date: dateInDays(start + 2) });

    async function paidRental(status, start = 10) {
        const car = await prepareCar();
        const id = await prepareRental(car.car_id, start, start + 2, status);
        await recordPayment(id);
        return { id, car };
    }

    async function replacement(price) {
        const car = await prepareCar();
        await db.query('UPDATE cars SET price_per_day = $1 WHERE car_id = $2', [price, car.car_id]);
        return { car_id: car.car_id };
    }

    test.each(['admin', 'manager'])('Закрытые статусы и истёкший резерв через /%s', async role => {
        const car = await prepareCar();
        for (const status of ['pending_payment', 'payment_in_progress', 'cancelled', 'rejected']) {
            const id = await prepareRental(car.car_id, 10, 12, status);
            if (status === 'pending_payment') {
                await db.query("UPDATE rentals SET hold_expires_at = NOW() - INTERVAL '1 minute' WHERE rental_id = $1", [id]);
            }
            const result = await editRental(id, role, move(20)).expect(409);
            expect(result.body.error).toBe('Rental cannot be edited');
        }
    });

    test.each(['admin', 'manager'])('Нельзя изменить владельца, сумму или срок через /%s', async role => {
        const { id } = await paidRental('confirmed');
        await editRental(id, role, { user_id: adminId }).expect(400);
        await editRental(id, role, { ...move(15), total_price: 9000 }).expect(400);
        await editRental(id, role, { end_date: dateInDays(13) }).expect(409);
        await editRental(id, role, { start_date: dateInDays(11) }).expect(409);
        await editRental(id, role, { start_date: dateInDays(14) }).expect(400);
        const { rows } = await db.query('SELECT user_id, total_price, start_date::text, end_date::text FROM rentals WHERE rental_id = $1', [id]);
        expect(rows[0]).toEqual({ user_id: userId, total_price: 9000, ...move(10) });
    });

    test.each(['pending', 'confirmed'])('Замена до выдачи в статусе %s', async status => {
        const { id } = await paidRental(status);
        await editRental(id, 'manager', await replacement(3000)).expect(200);
        for (const price of [5000, 1000]) {
            const target = await replacement(price);
            await editRental(id, 'manager', target).expect(409);
            const result = await editRental(id, 'admin', target).expect(200);
            expect(result.body.rental).toMatchObject({ ...target, total_price: 9000, user_id: userId });
        }
    });

    test('Активная аренда — только администратор и только замена автомобиля', async () => {
        const { id } = await paidRental('active');
        const target = await replacement(5000);
        await editRental(id, 'manager', target).expect(409);
        await editRental(id, 'admin', { ...target, ...move(15) }).expect(409);
        const result = await editRental(id, 'admin', target).expect(200);
        expect(result.body.rental).toMatchObject({ ...target, total_price: 9000, ...move(10) });
    });

    test('Завершённая аренда — администратор исправляет только даты', async () => {
        const { id, car } = await paidRental('completed', -20);
        await editRental(id, 'manager', move(-15)).expect(409);
        await editRental(id, 'admin', await replacement(3000)).expect(409);
        await editRental(id, 'admin', { end_date: dateInDays(-17) }).expect(409);
        const result = await editRental(id, 'admin', move(-15)).expect(200);
        expect(result.body.rental).toMatchObject({ ...move(-15), car_id: car.car_id, total_price: 9000 });
    });

    test('История не пересекается даже на один день, соседние даты допустимы', async () => {
        const { id, car } = await paidRental('completed', -30);
        await prepareRental(car.car_id, -20, -18, 'completed');
        await editRental(id, 'admin', move(5)).expect(409);
        await editRental(id, 'admin', move(-22)).expect(409);
        await editRental(id, 'admin', move(-23)).expect(200);
    });

    test('Два исправления истории одной машины не могут занять один период', async () => {
        const { id, car } = await paidRental('completed', -40);
        const other = await prepareRental(car.car_id, -30, -28, 'completed');
        await recordPayment(other);
        const results = await Promise.all([id, other].map(n => editRental(n, 'admin', move(-10))));
        expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    });

    test('Нет успешного платежа или сумма отличается', async () => {
        const car = await prepareCar();
        const id = await prepareRental(car.car_id, 10, 12);
        await editRental(id, 'admin', move(15)).expect(409);
        await recordPayment(id, -1);
        await editRental(id, 'admin', move(15)).expect(409);
    });

    test('Менеджер не может обойти ограничение тарифа через маршрут администратора', async () => {
        const { id } = await paidRental('confirmed');
        const target = await replacement(5000);
        await request(BASE_URL).patch('/rentals/' + id + '/admin')
            .set('Cookie', managerCookie).send(target).expect(403);
    });

    test('Две аренды на те же даты нельзя одновременно перенести на один автомобиль', async () => {
        const first = await paidRental('confirmed');
        const second = await paidRental('confirmed');
        const target = await replacement(3000);
        const results = await Promise.all([
            editRental(first.id, 'admin', target),
            editRental(second.id, 'manager', target)
        ]);
        expect(results.map(result => result.status).sort()).toEqual([200, 409]);
        const saved = await db.query('SELECT rental_id FROM rentals WHERE car_id = $1', [target.car_id]);
        expect(saved.rowCount).toBe(1);
    });

    test('Нельзя заменить на занятый или недоступный автомобиль', async () => {
        const { id } = await paidRental('pending');
        const target = await replacement(3000);
        await prepareRental(target.car_id, 11, 12, 'confirmed');
        await editRental(id, 'admin', target).expect(409);
        await db.query("UPDATE cars SET status = 'maintenance' WHERE car_id = $1", [target.car_id]);
        await editRental(id, 'admin', { ...target, ...move(20) }).expect(409);
    });
});

describe('GET /rentals', () => {
    let car;
    let firstRentalId;
    let secondRentalId;
    let thirdRentalId;

    beforeAll(async () => {
        car = await prepareCar();

        firstRentalId = await prepareRental(
            car.car_id, 10, 12, 'pending'
        );

        secondRentalId = await prepareRental(
            car.car_id, 20, 22, 'confirmed'
        );

        thirdRentalId = await prepareRental(
            car.car_id, 30, 32, 'cancelled'
        );
    });

    test('Пагинация с учётом фильтра по автомобилю', async () => {
        const response = await request(BASE_URL)
            .get('/rentals')
            .set('Cookie', adminCookie)
            .query({
                car_id: car.car_id,
                limit: 2,
                offset: 0
            });

        expect(response.status).toBe(200);
        expect(response.body.items).toHaveLength(2);

        expect(response.body.pagination).toEqual({
            total: 3,
            limit: 2,
            offset: 0,
            has_more: true
        });

        expect(response.body.items.map(rental => rental.rental_id))
            .toEqual([thirdRentalId, secondRentalId]);
    });

    test('Получение последней страницы аренд', async () => {
        const response = await request(BASE_URL)
            .get('/rentals')
            .set('Cookie', adminCookie)
            .query({
                car_id: car.car_id,
                limit: 2,
                offset: 2
            });

        expect(response.status).toBe(200);
        expect(response.body.items).toHaveLength(1);

        expect(response.body.pagination).toEqual({
            total: 3,
            limit: 2,
            offset: 2,
            has_more: false
        });

        expect(response.body.items[0].rental_id)
            .toBe(firstRentalId);
    });

    test('Фильтрация по ID аренды', async () => {
        const response = await request(BASE_URL)
            .get('/rentals')
            .set('Cookie', adminCookie)
            .query({
                rental_id: secondRentalId
            });

        expect(response.status).toBe(200);
        expect(response.body.items).toHaveLength(1);
        expect(response.body.pagination.total).toBe(1);

        expect(response.body.items[0].rental_id)
            .toBe(secondRentalId);
    });

    test('Фильтрация по нескольким статусам', async () => {
        const response = await request(BASE_URL)
            .get('/rentals')
            .set('Cookie', adminCookie)
            .query({
                car_id: car.car_id,
                status: 'pending,confirmed'
            });

        expect(response.status).toBe(200);
        expect(response.body.items).toHaveLength(2);
        expect(response.body.pagination.total).toBe(2);

        expect(response.body.items.map(rental => rental.rental_id))
            .toEqual([secondRentalId, firstRentalId]);
    });

    test('Фильтрация по пересечению дат аренды', async () => {
        const response = await request(BASE_URL)
            .get('/rentals')
            .set('Cookie', adminCookie)
            .query({
                car_id: car.car_id,
                date_from: dateInDays(11),
                date_to: dateInDays(21)
            });

        expect(response.status).toBe(200);
        expect(response.body.items).toHaveLength(2);
        expect(response.body.pagination.total).toBe(2);

        expect(response.body.items.map(rental => rental.rental_id))
            .toEqual([secondRentalId, firstRentalId]);
    });

    test('Получение собственных аренд с пагинацией', async () => {
        const response = await request(BASE_URL)
            .get('/rentals/my')
            .set('Cookie', clientCookie)
            .query({
                car_id: car.car_id,
                limit: 2,
                offset: 0
            });

        expect(response.status).toBe(200);
        expect(response.body.items).toHaveLength(2);

        expect(response.body.pagination).toEqual({
            total: 3,
            limit: 2,
            offset: 0,
            has_more: true
        });

        expect(response.body.items.map(rental => rental.rental_id))
            .toEqual([thirdRentalId, secondRentalId]);
    });

    test('Клиент не может получить чужие аренды', async () => {
        const foreignCar = await prepareCar();

        const foreignRentalId = await prepareRental(
            foreignCar.car_id, 40, 42, 'confirmed', adminId
        );

        const response = await request(BASE_URL)
            .get('/rentals/my')
            .set('Cookie', clientCookie)
            .query({
                user_id: adminId,
                rental_id: foreignRentalId,
                search: foreignCar.brand
            });

        expect(response.status).toBe(200);
        expect(response.body.items).toHaveLength(0);
        expect(response.body.pagination.total).toBe(0);
    });
});

