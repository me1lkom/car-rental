import { randomUUID } from 'node:crypto';
import { test, expect, afterAll } from 'vitest';
import { db } from './helpers/db.js';
import { isLastAdmin, blockUser } from '../../dist/repositories/users.repository.js';

afterAll(async () => { await db.end(); });

test('Из двух последних администраторов при параллельной блокировке остаётся один', async () => {
    // Собственная схема исключает влияние пользователей других параллельных тестов.
    const schema = 'admin_guard_' + randomUUID().replaceAll('-', '');
    await db.query('CREATE SCHEMA ' + schema);
    try {
        await db.query(`
            CREATE TABLE ${schema}.roles AS SELECT * FROM public.roles;
            CREATE TABLE ${schema}.users AS SELECT * FROM public.users WITH NO DATA;
            INSERT INTO ${schema}.users (user_id, role_id)
            SELECT n, role_id FROM ${schema}.roles CROSS JOIN generate_series(1,2) n
            WHERE name = 'admin';
        `);

        async function block(id) {
            const client = await db.connect();
            try {
                await client.query('BEGIN');
                await client.query('SET LOCAL search_path TO ' + schema);
                const last = await isLastAdmin(id, client);
                if (!last) await blockUser(id, client);
                await client.query('COMMIT');
                return last;
            } catch (error) {
                await client.query('ROLLBACK');
                throw error;
            } finally {
                client.release();
            }
        }

        expect((await Promise.all([block(1), block(2)])).sort()).toEqual([false, true]);
        const remaining = await db.query(`SELECT user_id FROM ${schema}.users WHERE blocked_at IS NULL`);
        expect(remaining.rowCount).toBe(1);
        expect(await block(remaining.rows[0].user_id)).toBe(true);
    } finally {
        await db.query('DROP SCHEMA ' + schema + ' CASCADE');
    }
});
