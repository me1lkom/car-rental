import { randomUUID } from 'node:crypto';
import { activateRental, completeRental, cancelRental } from '../../dist/services/rentals.service.js';
import pool from '../../dist/db/database.js';
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest';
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

const userIds = [];
const carIds = [];
const rentalIds = [];

let clientId;
let adminCookie;
let clientCookie;

function dateInDays(days) {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + days);
    return date.toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' });
}

async function prepareRental(status = 'pending_payment', start = 0) {
    const car = await createTestCar();
    carIds.push(car.car_id);

    const result = await db.query(`
        INSERT INTO rentals (
            user_id, car_id, start_date, end_date,
            total_price, status_id, hold_expires_at
        )
        VALUES (
            $1, $2, $3, $4, 9000,
            (SELECT status_id FROM rental_statuses WHERE code = $5),
            CASE
                WHEN $5 = 'pending_payment'
                THEN NOW() + INTERVAL '15 minutes'
                ELSE NULL
            END
        )
        RETURNING rental_id
    `, [
        clientId,
        car.car_id,
        dateInDays(start),
        dateInDays(start + 2),
        status
    ]);

    const id = result.rows[0].rental_id;
    rentalIds.push(id);

    return id;
}

async function getStatus(rentalId) {
    const result = await db.query(`
        SELECT rs.code
        FROM rentals r
        JOIN rental_statuses rs ON r.status_id = rs.status_id
        WHERE r.rental_id = $1
    `, [rentalId]);

    return result.rows[0]?.code;
}

beforeAll(async () => {
    for (const role of ['client', 'admin']) {
        const user = await createTestUser(role);
        userIds.push(user.user_id);

        const cookie = await createTestAccessCookie(user.user_id);

        if (role === 'client') {
            clientId = user.user_id;
            clientCookie = cookie;
        } else {
            adminCookie = cookie;
        }
    }
});

afterAll(async () => {
    try {
        await db.query('DELETE FROM payments WHERE rental_id = ANY($1)', [rentalIds]);
        for (const id of rentalIds) {
            await db.query('DELETE FROM rentals WHERE rental_id = $1', [id]);
        }

        for (const id of carIds) {
            await db.query('DELETE FROM cars WHERE car_id = $1', [id]);
        }

        for (const id of userIds) {
            await db.query(
                'DELETE FROM refresh_sessions WHERE user_id = $1',
                [id]
            );
            await db.query('DELETE FROM users WHERE user_id = $1', [id]);
        }
    } finally {
        await Promise.all([db.end(), pool.end()]);
    }
});

describe('Жизненный цикл аренды', () => {

    test('Полный цикл от оплаты до завершения', async () => {
        const id = await prepareRental();

        const payment = await request(BASE_URL).post('/payments')
            .set('Cookie', clientCookie).send({ rental_id: id }).expect(201);
        const { external_payment_id, payment_id } = payment.body;
        expect(await getStatus(id)).toBe('payment_in_progress');
        const webhook = () => request('http://payment:3002').post('/webhooks/yookassa')
            .send({ type: 'notification', event: 'payment.succeeded',
                object: { id: external_payment_id, status: 'succeeded' } });
        const callback = await webhook().expect(200);
        await webhook().expect(200);

        const audit = await db.query(`
            SELECT action, request_id, actor_type FROM audit_logs
            WHERE (entity_type = 'payment' AND entity_id = $1)
               OR (entity_type = 'rental' AND entity_id = $2)
            ORDER BY log_id
        `, [payment_id, id]);
        expect(audit.rows.map(row => row.action)).toEqual([
            'payment.created', 'rental.payment_started', 'payment.pending',
            'payment.succeeded', 'rental.paid'
        ]);
        for (const row of audit.rows.slice(3)) {
            expect(row.actor_type).toBe('service');
            expect(row.request_id).toBe(callback.headers['x-request-id']);
        }
        expect(await getStatus(id)).toBe('pending');

        for (const [action, expectedStatus] of [
            ['confirm', 'confirmed'],
            ['activate', 'active'],
            ['complete', 'completed']
        ]) {
            const response = await request(BASE_URL)
                .patch(`/rentals/${id}/${action}`)
                .set('Cookie', adminCookie);

            expect(response.status).toBe(200);
            expect(await getStatus(id)).toBe(expectedStatus);
        }
    });

    test.each([
        ['pending', 'confirm', 'confirmed'],
        ['pending', 'reject', 'rejected'],
        ['confirmed', 'activate', 'active'],
        ['active', 'complete', 'completed'],
        ['pending_payment', 'cancel', 'cancelled']
    ])('%s → %s → %s', async (initial, action, expected) => {
        const id = await prepareRental(initial);

        const response = await request(BASE_URL)
            .patch(`/rentals/${id}/${action}`)
            .set('Cookie', adminCookie)
            .send({ reason: 'Тест смены статуса' });

        expect(response.status).toBe(200);
        expect(await getStatus(id)).toBe(expected);
    });

    test.each([
        ['confirmed', 'activate', 30],
        ['active', 'complete', 30],
        ['active', 'cancel', 0]
    ])('Обычный режим запрещает %s → %s', async (initial, action, start) => {
        const id = await prepareRental(initial, start);
        await request(BASE_URL).patch('/rentals/' + id + '/' + action).set('Cookie', adminCookie)
            .send({ reason: 'Проверка', demo: true }).expect(409);
        expect(await getStatus(id)).toBe(initial);
    });

    test('Нельзя начать оплату после перевода машины в обслуживание', async () => {
        const id = await prepareRental();
        await db.query(`UPDATE cars SET status = 'maintenance'
            WHERE car_id = (SELECT car_id FROM rentals WHERE rental_id = $1)`, [id]);
        await request(BASE_URL).post('/payments').set('Cookie', clientCookie)
            .send({ rental_id: id }).expect(409, { error: 'Car unavailable' });
        expect(await getStatus(id)).toBe('pending_payment');
        expect((await db.query('SELECT 1 FROM payments WHERE rental_id = $1', [id])).rowCount).toBe(0);
    });

    test('Деморежим действует только для администратора вне production и отмечается в аудите', async () => {
        const id = await prepareRental('confirmed', 30);
        const active = await prepareRental('active');
        const context = (role = 'admin') => ({
            actor_type: 'user', actor_id: userIds[1], actor_role: role,
            request_id: randomUUID(), log: { info: vi.fn(), error: vi.fn() }
        });
        try {
            vi.stubEnv('RENTAL_DEMO_MODE', 'true');
            vi.stubEnv('NODE_ENV', 'production');
            expect((await activateRental(id, context())).ok).toBe(false);
            vi.stubEnv('NODE_ENV', 'test');
            expect((await activateRental(id, context('manager'))).ok).toBe(false);
            expect((await activateRental(id, context())).ok).toBe(true);
            expect((await completeRental(id, context())).ok).toBe(true);
            expect((await cancelRental(active, { ...context(), reason: 'Демонстрация' })).ok).toBe(true);
            const log = await db.query(`SELECT metadata FROM audit_logs WHERE entity_type = 'rental'
                AND entity_id = ANY($1) AND action IN ('rental.activated','rental.completed','rental.cancelled')`,
                [[id, active]]);
            expect(log.rowCount).toBe(3);
            expect(log.rows.every(row => row.metadata.demo_override === true)).toBe(true);
        } finally {
            vi.unstubAllEnvs();
        }
    });

    test('Нельзя подтвердить неоплаченную аренду', async () => {
        const id = await prepareRental('pending_payment');

        const response = await request(BASE_URL)
            .patch(`/rentals/${id}/confirm`)
            .set('Cookie', adminCookie);

        expect(response.status).toBe(409);
        expect(response.body.error)
            .toBe('Invalid rental status transition');
        expect(await getStatus(id)).toBe('pending_payment');
    });

    test('Нельзя оплатить аренду с истёкшим удержанием', async () => {
        const id = await prepareRental();

        await db.query(`
            UPDATE rentals
            SET hold_expires_at = NOW() - INTERVAL '1 minute'
            WHERE rental_id = $1
        `, [id]);

        await request(BASE_URL).post('/payments')
            .set('Cookie', clientCookie).send({ rental_id: id }).expect(404);
        const payments = await db.query('SELECT 1 FROM payments WHERE rental_id = $1', [id]);
        expect(payments.rowCount).toBe(0);
        expect(await getStatus(id)).toBe('pending_payment');
    });

    test('Клиент не может подтверждать аренду', async () => {
        const id = await prepareRental('pending');

        const response = await request(BASE_URL)
            .patch(`/rentals/${id}/confirm`)
            .set('Cookie', clientCookie);

        expect(response.status).toBe(403);
        expect(await getStatus(id)).toBe('pending');
    });

});