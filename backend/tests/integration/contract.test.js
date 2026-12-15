import { randomUUID } from 'node:crypto';
import { test, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { clientRoutes } from '../../dist/routes/registry.js';
import { db } from './helpers/db.js';
import { createTestUser, createTestAccessCookie, createTestCar, makeTestUser } from './helpers/test-data.js';

const api = request(process.env.API_BASE_URL);
const code = randomUUID().slice(0, 20);
let admin, client, cookie, car;

beforeAll(async () => {
    admin = await createTestUser('admin');
    client = await createTestUser();
    cookie = await createTestAccessCookie(admin.user_id);
    car = await createTestCar();
});

afterAll(async () => {
    try {
        await db.query('DELETE FROM extras WHERE code=$1', [code]);
        await db.query('DELETE FROM cars WHERE car_id=$1', [car?.car_id]);
        await db.query('DELETE FROM refresh_sessions WHERE user_id=$1', [admin?.user_id]);
        await db.query('DELETE FROM users WHERE user_id IN ($1,$2)', [admin?.user_id, client?.user_id]);
    } finally {
        await db.end();
    }
});

test('Каждая клиентская операция Express описана в OpenAPI и наоборот', async () => {
    const { body } = await api.get('/openapi.json').expect(200);
    const expected = [];
    for (const [prefix, router] of clientRoutes) {
        for (const { route } of router.stack) {
            if (!route) continue;
            const path = (prefix + route.path).replace(/\/$/, '').replace(/:(\w+)/g, '{$1}');
            for (const method of Object.keys(route.methods)) expected.push(method + ' ' + path);
        }
    }
    const documented = Object.entries(body.paths).flatMap(([path, item]) =>
        Object.keys(item).filter(key => /^(get|post|patch|put|delete|head|options|trace)$/.test(key))
            .map(method => method + ' ' + path));
    expect(documented.sort()).toEqual(expected.sort());
});

test('Услуги возвращают массив и объект, повтор кода даёт 409', async () => {
    const data = { code, name: 'Проверка', price: 250, pricing_type: 'fixed' };
    const { body } = await api.post('/extras').set('Cookie', cookie).send(data).expect(201);
    expect(body).toMatchObject(data);
    await api.post('/extras').set('Cookie', cookie).send(data).expect(409);
    expect((await api.get('/extras').expect(200)).body).toContainEqual(body);
    expect((await api.get('/extras/' + body.extra_id).expect(200)).body).toEqual(body);
    const result = await api.patch('/extras/' + body.extra_id).set('Cookie', cookie).send({ price: 375 }).expect(200);
    expect(result.body).toEqual({ ...body, price: 375 });
});

test('Дубли номера, email и телефона не дают 500', async () => {
    await api.post('/cars').set('Cookie', cookie).send(car).expect(409);
    for (const field of ['email', 'phone']) {
        await api.patch('/users/' + client.user_id + '/admin').set('Cookie', cookie)
            .send({ [field]: admin[field] }).expect(409);
    }
});

test('Профиль и автомобиль проверяются до записи', async () => {
    await api.post('/auth/registration').send({ ...makeTestUser(), surname: 'я'.repeat(51) }).expect(400);
    for (const data of [{ license_plate: 'x'.repeat(21) }, { body_type_id: 2147483647 },
        { description: 'x'.repeat(501) }, { price_per_day: 2147483648 }]) {
        await api.patch('/cars/' + car.car_id).set('Cookie', cookie).send(data).expect(400);
    }
});

test('Некорректные ID в пути, фильтрах и теле запроса дают 400', async () => {
    for (const id of ['2147483648', '1e2', '1.0', '0x10', '0']) {
        await api.get('/cars/' + id).expect(400);
        await api.get('/cars').query({ car_id: id }).expect(400);
    }
    await api.post('/cars/favorite').set('Cookie', cookie).expect(400);
    for (const car_id of [true, [1], 2147483648]) {
        await api.post('/cars/favorite').set('Cookie', cookie).send({ car_id }).expect(400);
    }
    await api.post('/payments').set('Cookie', cookie).send({ rental_id: 2147483648 }).expect(400);
});
