import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { S3Client, ListObjectsV2Command, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { db } from './helpers/db.js';
import { makeTestCar, createTestUser, createTestAccessCookie } from './helpers/test-data.js';
import pool from '../../dist/db/database.js';
import { changePhotos } from '../../dist/services/car-photos.service.js';

const api = request(process.env.API_BASE_URL);
const endpoint = process.env.S3_ENDPOINT;
const Bucket = process.env.S3_BUCKET;
if (endpoint !== 'http://rustfs:9000' || process.env.S3_ACCESS_KEY !== 'photo-test-user'
    || Bucket !== 'car-rental-public' || process.env.API_BASE_URL !== 'http://backend-test:3000') {
    throw new Error('Photo tests require the isolated Compose project');
}
const s3 = new S3Client({ endpoint, region: 'us-east-1', forcePathStyle: true, credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY, secretAccessKey: process.env.S3_SECRET_KEY
} });
const keys = async () => (await s3.send(new ListObjectsV2Command({ Bucket, Prefix: 'cars/' })))
    .Contents?.map(item => item.Key).sort() ?? [];
const users = [];
const cars = [];
const cookies = {};
const legacy = 'https://example.org/legacy.jpg';
const uri = id => '/cars/' + id + '/photos';
const upload = (id, count = 1) => {
    const call = api.post(uri(id)).set('Cookie', cookies.manager);
    for (let i = 0; i < count; i++) call.attach('photos', png, 'file.png');
    return call;
};
const create = async () => {
    const data = { ...await makeTestCar(), image_url: legacy };
    const res = await api.post('/cars').set('Cookie', cookies.admin).send(data).expect(201);
    cars.push(res.body.car_id);
    expect(res.body.image_url).toBe(legacy);
    return res.body.car_id;
};
const details = async id => (await api.get('/cars/' + id).expect(200)).body;
const example = (width, height) => sharp({ create: { width, height, channels: 3, background: '#8fa375' } });
let png, jpeg, webp, dir, file, ctx;

beforeAll(async () => {
    for (const role of ['manager', 'admin', 'client']) {
        const { user_id } = await createTestUser(role);
        users.push(user_id);
        cookies[role] = await createTestAccessCookie(user_id);
    }
    png = await example(40, 20).png().toBuffer();
    jpeg = await example(2400, 1200).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    webp = await example(30, 30).webp().toBuffer();
    dir = await mkdtemp(join(tmpdir(), 'photo-test-'));
    file = { path: join(dir, 'upload.png'), mimetype: 'image/png' };
    await writeFile(file.path, png);
    ctx = { actor_type: 'user', actor_id: users[0], actor_role: 'manager', request_id: randomUUID(),
        log: { info: vi.fn(), error: vi.fn() } };
});

afterAll(async () => {
    vi.restoreAllMocks();
    try {
        const rows = await db.query('SELECT object_key FROM car_photos WHERE car_id=ANY($1)', [cars]);
        await db.query("DELETE FROM audit_logs WHERE entity_type='car' AND entity_id=ANY($1)", [cars]);
        await db.query('DELETE FROM cars WHERE car_id=ANY($1)', [cars]);
        for (const { object_key } of rows.rows) await s3.send(new DeleteObjectCommand({ Bucket, Key: object_key }));
        await db.query('DELETE FROM refresh_sessions WHERE user_id=ANY($1)', [users]);
        await db.query('DELETE FROM users WHERE user_id=ANY($1)', [users]);
    } finally {
        if (dir) await rm(dir, { recursive: true, force: true });
        await Promise.all([db.end(), pool.end()]);
        s3.destroy();
    }
});

test('Multipart создание, EXIF, публичное чтение, gateway и закрытая запись', async () => {
    const data = await makeTestCar();
    const call = api.post('/cars').set('Cookie', cookies.manager);
    for (const [k,v] of Object.entries(data)) call.field(k, String(v));
    const { body } = await call.field('image_url', legacy).attach('photos', jpeg, 'a.jpg')
        .attach('photos', png, 'b.png').attach('photos', webp, 'c.webp').expect(201);
    const id = body.car_id;
    cars.push(id);
    expect(body.photos).toHaveLength(3);
    const [a,b,c] = body.photos;
    expect(a.is_primary).toBe(true);
    expect(a.object_key).toBeUndefined();
    expect(body.image_url).toBe(a.url);
    const catalog = await api.get('/cars?car_id=' + id).expect(200);
    expect(catalog.body.items[0].image_url).toBe(a.url);
    expect(catalog.body.items[0].photos).toBeUndefined();
    expect((await details(id)).photos).toEqual(body.photos);
    for (const [photo, width, height] of [[a,960,1920],[b,40,20],[c,30,30]]) {
        const response = await fetch(photo.url);
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toBe('image/webp');
        const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
        expect(meta).toMatchObject({ format: 'webp', width, height });
        expect(meta.exif).toBeUndefined();
        expect(meta.orientation).toBeUndefined();
    }
    const gateway = 'http://tunnel-gateway:8080';
    const path = new URL(a.url).pathname;
    await request(gateway).post('/webhooks/yookassa').send({}).expect(400);
    await request(gateway).get(path + '?list-type=2').expect(403);
    for (const method of ['GET', 'HEAD']) expect((await fetch(gateway + path, { method })).status).toBe(200);
    for (const path of ['/', '/admin', '/cars', '/webhooks/yookassa', '/car-rental-public/']) {
        expect((await fetch(gateway + path)).status).toBe(403);
    }
    expect((await fetch(gateway + path, { method: 'PUT' })).status).toBe(403);
    expect((await fetch(endpoint + '/' + Bucket + '?list-type=2')).status).toBe(403);
    for (const method of ['PUT', 'DELETE']) {
        expect((await fetch(endpoint + '/' + Bucket + '/cars/' + randomUUID() + '.webp', { method })).status).toBe(403);
    }
});

test('Изменение порядка, выбор главного, замена, архив и возврат старого URL', async () => {
    const id = await create();
    const { body } = await upload(id, 3).expect(201);
    const [a,b,c] = body.photos;
    await api.patch('/cars/' + id).set('Cookie', cookies.manager)
        .send({ image_url: a.url, description: 'Обновлено старым клиентом' }).expect(200);
    const patch = path => api.patch(uri(id) + path).set('Cookie', cookies.admin);
    await patch('/order').send({ photo_ids: [a.id,a.id] }).expect(400);
    await patch('/order').send({ photo_ids: [a.id,b.id] }).expect(409);
    await patch('/order').send({ photo_ids: [c.id,b.id,a.id] }).expect(200);
    expect((await details(id)).image_url).toBe(a.url);
    await patch('/' + b.id + '/primary').expect(200);
    const changed = await api.put(uri(id) + '/' + b.id).set('Cookie', cookies.manager)
        .attach('photo', jpeg, 'new.jpg').expect(200);
    expect(changed.body.photos[1]).toMatchObject({ id: b.id, is_primary: true, sort_order: 1 });
    expect(changed.body.image_url).not.toBe(b.url);
    expect((await fetch(b.url)).ok).toBe(false);
    await api.delete('/cars/' + id).set('Cookie', cookies.admin).send({ reason: 'Тест архива' }).expect(200);
    await api.get('/cars/' + id).expect(404);
    await upload(id).expect(404);
    expect((await api.get('/cars/' + id + '/admin').set('Cookie', cookies.admin)).body.photos).toHaveLength(3);
    await api.patch('/cars/' + id + '/restore').set('Cookie', cookies.admin).expect(200);
    expect((await details(id)).image_url).toBe(changed.body.image_url);
    for (const photo of [b,c,a]) {
        const result = await api.delete(uri(id) + '/' + photo.id).set('Cookie', cookies.manager).expect(200);
        if (photo === b) expect(result.body.image_url).toBe(c.url);
    }
    expect(await details(id)).toMatchObject({ image_url: legacy, photos: [] });
});

test('Права, поддельный MIME, повреждение, лимиты и принадлежность фотографии', async () => {
    const id = await create();
    await api.post(uri(id)).expect(401);
    for (const [method,suffix] of [['post',''],['delete','/1'],['put','/1'],['patch','/order'],['patch','/1/primary']]) {
        await api[method](uri(id) + suffix).set('Cookie', cookies.client).expect(403);
    }
    await api.post('/cars').set('Cookie', cookies.client).attach('photos', png, 'x.png').expect(403);
    const add = () => api.post(uri(id)).set('Cookie', cookies.admin);
    await add().send({}).expect(415);
    await add().attach('photos', png, 'fake.jpg').expect(415);
    await add().attach('photos', jpeg.subarray(0, 200), 'broken.jpg').expect(415);
    await add().attach('photos', Buffer.alloc(10485761), 'big.png').expect(413);
    await upload(id, 11).expect(413);
    await add().attach('other', png, 'x.png').expect(400);
    const other = await create();
    const photo = (await upload(other).expect(201)).body.photos[0];
    await api.delete(uri(id) + '/' + photo.id).set('Cookie', cookies.admin).expect(404);
    expect((await details(other)).image_url).toBe(photo.url);
    expect((await details(id)).photos).toEqual([]);
});

test('При конкуренции за десятое место лишний PUT компенсируется', async () => {
    const id = await create();
    await upload(id, 9).expect(201);
    const previous = await keys();
    const results = await Promise.all([upload(id), upload(id)]);
    expect(results.map(r => r.status).sort()).toEqual([201,409]);
    const { photos } = await details(id);
    expect(photos.map(p => p.sort_order)).toEqual([0,1,2,3,4,5,6,7,8,9]);
    expect(photos.filter(p => p.is_primary)).toHaveLength(1);
    expect(await keys()).toHaveLength(previous.length + 1);
    const select = photo => api.patch(uri(id) + '/' + photo.id + '/primary').set('Cookie', cookies.admin);
    await Promise.all([select(photos[1]).expect(200), select(photos[2]).expect(200)]);
    expect((await details(id)).photos.filter(p => p.is_primary)).toHaveLength(1);
}, 20000);

test('PostgreSQL отвергает создание после PUT, частичная обработка также компенсируется', async () => {
    const car = await makeTestCar();
    const id = (await api.post('/cars').set('Cookie', cookies.admin).send(car).expect(201)).body.car_id;
    cars.push(id);
    const previous = await keys();
    const call = api.post('/cars').set('Cookie', cookies.manager);
    for (const [k,v] of Object.entries(car)) call.field(k, String(v));
    await call.attach('photos', png, 'a.png').expect(409);
    expect(await keys()).toEqual(previous);
    await upload(id).attach('photos', Buffer.from('not a picture'), 'b.png').expect(415);
    expect(await keys()).toEqual(previous);
});

test('Отказ RustFS на втором PUT возвращает 502 и удаляет первый объект', async () => {
    const id = await create();
    const previous = await keys();
    const send = S3Client.prototype.send;
    let count = 0;
    const spy = vi.spyOn(S3Client.prototype, 'send').mockImplementation(function(command, ...args) {
        if (command.constructor.name === 'PutObjectCommand' && ++count === 2) {
            command.input.Bucket = 'missing-' + randomUUID();
        }
        return send.call(this, command, ...args);
    });
    try {
        await expect(changePhotos(id, { action: 'add' }, ctx, [file,file])).rejects.toMatchObject({ status: 502 });
    } finally { spy.mockRestore(); }
    expect(count).toBe(2);
    expect(await keys()).toEqual(previous);
    expect((await details(id)).photos).toEqual([]);
});

test('Сбой БД при замене сохраняет старое фото. Потеря ответа COMMIT сохраняет оба объекта', async () => {
    const id = await create();
    const photo = (await upload(id).expect(201)).body.photos[0];
    const previous = await keys();
    const replace = () => changePhotos(id, { action: 'replace', id: photo.id }, ctx, [file]);
    for (const phase of ['audit', 'commit']) {
        const client = await pool.connect();
        const original = client.query.bind(client);
        const query = vi.spyOn(client, 'query').mockImplementation(async (sql, ...args) => {
            if (phase === 'audit' && sql.includes('INSERT INTO audit_logs')) return original('SELECT 1/0');
            const result = await original(sql, ...args);
            if (phase === 'commit' && sql === 'COMMIT') throw new Error('Commit acknowledgement lost');
            return result;
        });
        const connect = vi.spyOn(pool, 'connect').mockResolvedValueOnce(client);
        try {
            await expect(replace()).rejects.toThrow(phase === 'commit' ? /acknowledgement/ : /division by zero/);
        } finally { query.mockRestore(); connect.mockRestore(); }
        const current = await details(id);
        expect((await fetch(photo.url)).status).toBe(200);
        if (phase === 'audit') {
            expect(current.image_url).toBe(photo.url);
            expect(await keys()).toEqual(previous);
        } else {
            expect(current.image_url).not.toBe(photo.url);
            expect((await fetch(current.image_url)).status).toBe(200);
            expect(ctx.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: 'photo.commit_unknown' }));
            await s3.send(new DeleteObjectCommand({ Bucket, Key: new URL(photo.url).pathname.slice(Bucket.length + 2) }));
        }
    }
});

test('Отказ DELETE после commit и при компенсации логируется без потери актуальной ссылки', async () => {
    const id = await create();
    const previous = await keys();
    const first = (await upload(id).expect(201)).body.photos[0];
    const send = S3Client.prototype.send;
    const spy = vi.spyOn(S3Client.prototype, 'send').mockImplementation(function(command, ...args) {
        if (command.constructor.name === 'DeleteObjectCommand') return Promise.reject(new Error('Delete unavailable'));
        return send.call(this, command, ...args);
    });
    try {
        const updated = await changePhotos(id, { action: 'replace', id: first.id }, ctx, [file]);
        expect(updated.image_url).not.toBe(first.url);
        await expect(changePhotos(id, { action: 'replace', id: 2147483647 }, ctx, [file]))
            .rejects.toMatchObject({ status: 404 });
        expect((await details(id)).image_url).toBe(updated.image_url);
        expect((await fetch(updated.image_url)).status).toBe(200);
        for (const phase of ['compensation', 'after_commit']) {
            expect(ctx.log.error).toHaveBeenCalledWith(expect.objectContaining({ event: 'photo.cleanup_failed', phase }));
        }
    } finally { spy.mockRestore(); }
    const current = (await db.query('SELECT object_key FROM car_photos WHERE car_id=$1', [id])).rows[0].object_key;
    const orphans = (await keys()).filter(key => key !== current && !previous.includes(key));
    expect(orphans).toHaveLength(2);
    for (const Key of orphans) await s3.send(new DeleteObjectCommand({ Bucket, Key }));
});

test('Одновременная замена одной фотографии не оставляет лишних файлов', async () => {
    const id = await create();
    const previous = await keys();
    const first = (await upload(id).expect(201)).body.photos[0];
    const replace = () => api.put(uri(id) + '/' + first.id).set('Cookie', cookies.manager).attach('photo', png, 'new.png').expect(200);
    const results = await Promise.all([replace(), replace()]);
    const current = await details(id);
    expect(results.map(r => r.body.image_url)).toContain(current.image_url);
    expect(current.photos).toHaveLength(1);
    expect((await fetch(current.image_url)).status).toBe(200);
    expect(await keys()).toHaveLength(previous.length + 1);
});
