import { test, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { db } from './helpers/db.js';
import { createTestUser, createTestAccessCookie, createTestCar } from './helpers/test-data.js';

const api = request(process.env.API_BASE_URL);
const users = [];
const cars = [];
let client, admin;

async function session(role) {
    const { user_id } = await createTestUser(role);
    users.push(user_id);
    return createTestAccessCookie(user_id);
}

async function makeCar() {
    const { car_id } = await createTestCar();
    cars.push(car_id);
    return car_id;
}

const toggle = (id, cookie = client) => api.post('/cars/favorite').set('Cookie', cookie).send({ car_id: id });
const profile = async cookie => (await api.get('/auth/me').set('Cookie', cookie).expect(200)).body.favorite_cars;

beforeAll(async () => {
    client = await session('client');
    admin = await session('admin');
});

afterAll(async () => {
    try {
        await db.query('DELETE FROM cars WHERE car_id = ANY($1)', [cars]);
        await db.query('DELETE FROM refresh_sessions WHERE user_id = ANY($1)', [users]);
        await db.query('DELETE FROM users WHERE user_id = ANY($1)', [users]);
    } finally {
        await db.end();
    }
});

test('Одновременное добавление на последнее место и снятие отметки при полном списке', async () => {
    const cookie = await session('client');
    const ids = await Promise.all(Array.from({ length: 11 }, makeCar));
    for (const id of ids.slice(0, 9)) await toggle(id, cookie).expect(200);
    const results = await Promise.all(ids.slice(9).map(id => toggle(id, cookie)));
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect(await profile(cookie)).toHaveLength(10);
    await toggle(ids[0], cookie).expect(200, { car_id: ids[0], is_favorite: false });
    expect(await profile(cookie)).toHaveLength(9);
});

test('Удаление машины убирает её у всех, восстановление не возвращает отметки', async () => {
    const id = await makeCar();
    expect(await profile(client)).toEqual([]);
    for (const cookie of [client, admin]) await toggle(id, cookie).expect(200);
    await api.delete('/cars/' + id).set('Cookie', admin).send({ reason: 'Списание' }).expect(200);
    expect((await db.query('SELECT 1 FROM favorite WHERE car_id = $1', [id])).rowCount).toBe(0);
    await toggle(id).expect(404);
    await api.patch('/cars/' + id + '/restore').set('Cookie', admin).expect(200);
    for (const cookie of [client, admin]) expect(await profile(cookie)).toEqual([]);
});

test('Два одновременных переключения одной отметки возвращают начальное состояние', async () => {
    const id = await makeCar();
    const results = await Promise.all([toggle(id), toggle(id)]);
    expect(results.map(r => r.body.is_favorite).sort()).toEqual([false, true]);
    expect(await profile(client)).toEqual([]);
});
