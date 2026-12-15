import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import request from 'supertest';
import { db } from './helpers/db.js';
import { createTestUser, createTestCar, createTestAccessCookie } from './helpers/test-data.js';
import { reconcilePayments } from '../../dist/services/payment.service.js';
import pool from '../../dist/db/database.js';

const api = request(process.env.API_BASE_URL);
const log = { info: vi.fn(), error: vi.fn(), child: () => log };
const cars = [];
let user, cookie;

beforeAll(async () => {
    user = await createTestUser();
    cookie = await createTestAccessCookie(user.user_id);
    vi.stubEnv('PAYMENT_SERVICE_URL', 'http://payment:3002');
    vi.stubEnv('PAYMENT_RETURN_URL', 'https://example.com');
    vi.stubEnv('INTERNAL_SERVICE_TOKEN', 'audit-test-internal');
});

afterAll(async () => {
    vi.unstubAllEnvs();
    try {
        await db.query('DELETE FROM payments WHERE rental_id IN (SELECT rental_id FROM rentals WHERE car_id = ANY($1))', [cars]);
        await db.query('DELETE FROM rentals WHERE car_id = ANY($1)', [cars]);
        await db.query('DELETE FROM cars WHERE car_id = ANY($1)', [cars]);
        await db.query('DELETE FROM refresh_sessions WHERE user_id = $1', [user.user_id]);
        await db.query('DELETE FROM users WHERE user_id = $1', [user.user_id]);
    } finally {
        await Promise.all([db.end(), pool.end()]);
    }
});

async function book(amount) {
    const { car_id } = await createTestCar();
    cars.push(car_id);
    const { rows } = await db.query(`
        INSERT INTO rentals (car_id, user_id, start_date, end_date, total_price, status_id, hold_expires_at)
        SELECT $1, $2, CURRENT_DATE+5, CURRENT_DATE+7, $3, status_id, NOW()+INTERVAL '15 minutes'
        FROM rental_statuses WHERE code = 'pending_payment' RETURNING rental_id
    `, [car_id, user.user_id, amount]);
    return rows[0].rental_id;
}

const pay = rental_id => api.post('/payments').set('Cookie', cookie).send({ rental_id });

async function state(id) {
    const result = await db.query(`
        SELECT p.*, rs.code FROM payments p JOIN rentals r USING (rental_id)
        JOIN rental_statuses rs ON rs.status_id = r.status_id WHERE p.rental_id = $1
    `, [id]);
    expect(result.rowCount).toBe(1);
    return result.rows[0];
}

async function reconcile(id) {
    await db.query("UPDATE payments SET updated_at = NOW()-INTERVAL '3 minutes' WHERE rental_id = $1", [id]);
    await Promise.all([reconcilePayments(log), reconcilePayments(log)]);
}

test.each([[9101, 'succeeded', 'pending'], [9102, 'canceled', 'cancelled'], [9107, 'succeeded', 'pending']])(
    'Окончательный результат до записи pending, сумма %i', async (amount, status, code) => {
        const id = await book(amount);
        const { body } = await pay(id).expect(200);
        expect(body).toMatchObject({ status, confirmation_url: null });
        expect(await state(id)).toMatchObject({ status, code, external_payment_id: body.external_payment_id });
        const events = await db.query("SELECT action FROM audit_logs WHERE entity_type='payment' AND entity_id=$1 ORDER BY log_id", [body.payment_id]);
        expect(events.rows.map(row => row.action)).toEqual(['payment.created', 'payment.' + status]);
    }
);

test.each([[9103, 504], [9104, 502], [9105, 502], [9106, 502], [9108, 502]])(
    'Сбой при создании %i, повтор сохраняет ключ и платёж', async (amount, status) => {
        const id = await book(amount);
        await pay(id).expect(status);
        const first = await state(id);
        expect(first.status).toBe('creating');
        const { body } = await pay(id).expect(200);
        expect(body.payment_id).toBe(first.payment_id);
        expect(await state(id)).toMatchObject({ idempotency_key: first.idempotency_key, status: 'pending' });
    }
);

test('Два параллельных запуска возвращают одну ссылку и один внешний ID', async () => {
    const id = await book(9000);
    const results = await Promise.all([pay(id), pay(id)]);
    expect(results.map(r => r.status).sort()).toEqual([200, 201]);
    expect(results[0].body).toEqual(results[1].body);
    expect((await state(id)).external_payment_id).toBe(results[0].body.external_payment_id);
});

test.each([[9000, 'succeeded', 'pending'], [9109, 'canceled', 'cancelled']])(
    'Пропущено уведомление %s, сверка завершает платёж', async (amount, status, code) => {
        const id = await book(amount);
        const { body } = await pay(id).expect(201);
        await reconcile(id);
        expect(await state(id)).toMatchObject({ status, code });
        const result = await api.get('/payments/' + body.payment_id).set('Cookie', cookie).expect(200);
        expect(result.body).toMatchObject({ status, confirmation_url: null });
        const audit = await db.query("SELECT actor_type FROM audit_logs WHERE entity_id=$1 AND action=$2",
            [body.payment_id, 'payment.' + status]);
        expect(audit.rows).toEqual([{ actor_type: 'system' }]);
    }
);

test('Сбой аудита pending восстанавливается фоновым повтором', async () => {
    const id = await book(9000);
    await db.query(`ALTER TABLE audit_logs ADD CONSTRAINT test_pending_failure
        CHECK (action <> 'payment.pending' OR metadata->>'rental_id' <> '${id}') NOT VALID`);
    try {
        await pay(id).expect(500);
        expect((await state(id)).status).toBe('creating');
    } finally {
        await db.query('ALTER TABLE audit_logs DROP CONSTRAINT test_pending_failure');
    }
    await reconcile(id);
    expect((await state(id)).status).toBe('pending');
});

test('Старый ключ не используется ни автоматически, ни по запросу клиента', async () => {
    const id = await book(9103);
    await pay(id).expect(504);
    await db.query("UPDATE payments SET created_at=NOW()-INTERVAL '25 hours', updated_at=NOW()-INTERVAL '25 hours' WHERE rental_id=$1", [id]);
    await reconcilePayments(log);
    await pay(id).expect(409);
    const payment = await state(id);
    expect(payment.status).toBe('creating');
    expect(log.error).toHaveBeenCalledWith({ event: 'payment.manual_review', payment_id: payment.payment_id });
});

test('Сверка при несовпадении суммы не подтверждает аренду', async () => {
    const id = await book(9110);
    await pay(id).expect(201);
    await reconcile(id);
    expect(await state(id)).toMatchObject({ status: 'pending', code: 'payment_in_progress' });
});

test('Одновременные уведомления об отмене записывают один переход', async () => {
    const id = await book(9109);
    const { body } = await pay(id).expect(201);
    const cancel = () => request('http://payment:3002').post('/webhooks/yookassa').send({
        type: 'notification', event: 'payment.canceled',
        object: { id: body.external_payment_id, status: 'canceled' }
    }).expect(200);
    await Promise.all([cancel(), cancel()]);
    expect(await state(id)).toMatchObject({ status: 'canceled', code: 'cancelled' });
    const logs = await db.query("SELECT action FROM audit_logs WHERE entity_id=$1 AND action='payment.canceled'", [body.payment_id]);
    expect(logs.rowCount).toBe(1);
});
