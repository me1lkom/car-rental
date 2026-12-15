import { reviewActions } from '../types/audit.js';
import type { PoolClient } from 'pg';
import pool from '../db/database.js';
import type { PublicFilters, ReviewContent, StaffFilters } from '../schemas/reviews.schema.js';

export async function hasReview(client: PoolClient, rentalId: number) {
    const result = await client.query('SELECT 1 FROM reviews WHERE rental_id = $1', [rentalId]);
    return result.rowCount !== 0;
}

export async function insertReview(client: PoolClient, rentalId: number, data: ReviewContent) {
    const result = await client.query(`
        INSERT INTO reviews (rental_id, rating, comment) VALUES ($1,$2,$3)
        ON CONFLICT (rental_id) DO NOTHING RETURNING review_id
    `, [rentalId, data.rating, data.comment]);
    return result.rows[0]?.review_id as number | undefined;
}

export async function lockReview(client: PoolClient, id: number) {
    const result = await client.query(`
        SELECT v.*, r.user_id, r.car_id FROM reviews v
        JOIN rentals r USING (rental_id) WHERE v.review_id = $1 FOR UPDATE OF v
    `, [id]);
    return result.rows[0];
}

export async function resubmit(client: PoolClient, id: number, data: ReviewContent) {
    await client.query(`
        UPDATE reviews SET rating = $2, comment = $3, status = 'pending',
            moderated_by = NULL, moderated_at = NULL, reason = NULL, reason_code = NULL,
            updated_at = clock_timestamp(), version = version + 1
        WHERE review_id = $1
    `, [id, data.rating, data.comment]);
}

const joins = `FROM reviews v JOIN rentals r USING (rental_id)
    JOIN cars c USING (car_id) JOIN users u ON u.user_id = r.user_id`;

function fields(staff: boolean) {
    return `v.review_id, v.rating, v.comment, v.version, v.status, v.created_at, v.updated_at,
        v.published_at, v.moderated_at, v.reason_code, v.reason,
        ${staff ? "v.moderated_by, json_build_object('user_id', u.user_id, 'name', u.name) AS author,"
            : "(v.status = 'rejected') AS can_edit,"}
        json_build_object('car_id', c.car_id, 'brand', c.brand, 'model', c.model) AS car,
        json_build_object('rental_id', r.rental_id, 'start_date', r.start_date, 'end_date', r.end_date,
            'duration_days', r.end_date - r.start_date + 1) AS rental`;
}

export async function detail(id: number, ownerId?: number, db: PoolClient | typeof pool = pool) {
    const result = await db.query(`SELECT ${fields(ownerId === undefined)} ${joins}
        WHERE v.review_id = $1 AND ($2::int IS NULL OR r.user_id = $2)`, [id, ownerId]);
    return result.rows[0];
}

export async function list(filters: StaffFilters, ownerId?: number) {
    const args: unknown[] = [];
    const conditions: string[] = [];
    const keys = { status: 'v.status', rating: 'v.rating', user_id: 'r.user_id',
        car_id: 'r.car_id', rental_id: 'v.rental_id', moderated_by: 'v.moderated_by' } as const;
    for (const key of Object.keys(keys) as (keyof typeof keys)[]) {
        const value = key === 'user_id' ? ownerId ?? filters.user_id : filters[key];
        if (value !== undefined) conditions.push(keys[key] + ' = $' + args.push(value));
    }
    const from = joins + (conditions.length ? ' WHERE ' + conditions.join(' AND ') : '');
    const order = ownerId === undefined && filters.status === 'pending'
        ? 'v.updated_at, v.review_id' : 'v.updated_at DESC, v.review_id DESC';
    return page(fields(ownerId === undefined), from, args, order, filters);
}

async function page(columns: string, from: string, args: unknown[], order: string,
    { limit, offset }: { limit: number; offset: number }) {
    const count = await pool.query('SELECT count(*) ' + from, args);
    const total = Number(count.rows[0].count);
    const { rows: items } = await pool.query(`SELECT ${columns} ${from} ORDER BY ${order}
        LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, limit, offset]);
    return { items, pagination: { total, limit, offset, has_more: offset + items.length < total } };
}

export async function moderate(client: PoolClient, id: number, status: 'published' | 'rejected' | 'hidden',
    actorId: number, reasonCode?: string, reason?: string) {
    await client.query(`
        UPDATE reviews SET status = $2::varchar, moderated_by = $3, moderated_at = clock_timestamp(),
            reason_code = $4, reason = $5, version = version + 1, updated_at = clock_timestamp(),
            published_at = CASE WHEN $2::varchar = 'published' THEN COALESCE(published_at, clock_timestamp())
                                ELSE published_at END
        WHERE review_id = $1
    `, [id, status, actorId, reasonCode, reason]);
}

export async function history(id: number, filters: { limit: number; offset: number }) {
    const exists = await pool.query('SELECT 1 FROM reviews WHERE review_id = $1', [id]);
    if (!exists.rowCount) return null;
    return page(`a.action, a.created_at, a.reason, a.metadata->>'reason_code' AS reason_code,
        a.metadata->'comment_changed' AS comment_changed,
        json_build_object('role', a.actor_role, 'name',
            CASE WHEN a.actor_role IN ('manager','admin') THEN u.name END) AS actor,
        jsonb_strip_nulls(jsonb_build_object('status', a.old_values->'status',
            'rating', a.old_values->'rating')) AS old_values,
        jsonb_strip_nulls(jsonb_build_object('status', a.new_values->'status',
            'rating', a.new_values->'rating')) AS new_values`,
        `FROM audit_logs a LEFT JOIN users u ON a.actor_id = u.user_id
         WHERE a.entity_type = 'review' AND a.entity_id = $1 AND a.action = ANY($2::text[])`,
        [id, reviewActions], 'a.created_at DESC, a.log_id DESC', filters);
}

export async function published(carId: number, filters: PublicFilters) {
    const car = await pool.query('SELECT 1 FROM cars WHERE car_id = $1 AND deleted_at IS NULL', [carId]);
    if (!car.rowCount) return null;
    const order = {
        newest: 'v.published_at DESC', oldest: 'v.published_at',
        rating_desc: 'v.rating DESC, v.published_at DESC', rating_asc: 'v.rating, v.published_at DESC'
    };
    return page(`v.review_id, v.rating, v.comment, v.published_at,
        json_build_object('name', u.name) AS author,
        json_build_object('month', EXTRACT(MONTH FROM r.start_date)::int,
            'year', EXTRACT(YEAR FROM r.start_date)::int,
            'duration_days', r.end_date - r.start_date + 1) AS rental`,
        `${joins} WHERE r.car_id = $1 AND c.deleted_at IS NULL AND v.status = 'published'
            AND ($2::int IS NULL OR v.rating = $2)`,
        [carId, filters.rating], order[filters.sort] + ', v.review_id DESC', filters);
}
