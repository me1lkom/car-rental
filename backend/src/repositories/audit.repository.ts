import type { PoolClient } from 'pg';
import pool from '../db/database.js';
import { rentalActions, type AuditContext, type AuditEvent } from '../types/audit.js';
import type { AuditFilter } from '../schemas/audit.schema.js';

export async function insertAudit(client: PoolClient, ctx: AuditContext, event: AuditEvent) {
    await client.query(`
        INSERT INTO audit_logs (actor_type, actor_id, actor_role, action, entity_type,
            entity_id, old_values, new_values, metadata, reason, request_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    `, [ctx.actor_type, ctx.actor_id, ctx.actor_role, event.action, event.action.split('.')[0],
        event.entity_id, event.old_values, event.new_values, event.metadata, ctx.reason, ctx.request_id]);
}

export async function getAudit(id: string) {
    const result = await pool.query('SELECT * FROM audit_logs WHERE log_id = $1', [id]);
    return result.rows[0];
}

// История аренды не раскрывает произвольные поля JSON, идентификаторы платежей и клиентов.
function historyFields(column: 'old_values' | 'new_values') {
    return `NULLIF(jsonb_strip_nulls(jsonb_build_object(
        'car_id', a.${column}->'car_id', 'start_date', a.${column}->'start_date',
        'end_date', a.${column}->'end_date', 'status', a.${column}->'status'
    )), '{}'::jsonb) AS ${column}`;
}

export async function listAudit(filters: AuditFilter, rentalId?: number) {
    const args: unknown[] = [];
    const conditions: string[] = [];
    const bind = (value: unknown) => '$' + args.push(value);
    let columns = 'a.*';
    let join = '';
    if (rentalId !== undefined) {
        const rental = await pool.query('SELECT 1 FROM rentals WHERE rental_id = $1', [rentalId]);
        if (!rental.rowCount) return null;
        conditions.push("a.entity_type = 'rental'", `a.entity_id = ${bind(rentalId)}`,
            `a.action = ANY(${bind(rentalActions)}::text[])`);
        join = 'LEFT JOIN users u ON a.actor_id = u.user_id';
        columns = `a.action, a.created_at, a.reason,
            json_build_object('role', COALESCE(a.actor_role,a.actor_type),
                'name', CASE WHEN a.actor_role IN ('manager','admin') THEN u.name END) AS actor,
            ${historyFields('old_values')}, ${historyFields('new_values')}`;
    } else {
        for (const key of ['actor_id','actor_role','actor_type','entity_id','entity_type','action','request_id'] as const) {
            if (filters[key] !== undefined) conditions.push(`a.${key} = ${bind(filters[key])}`);
        }
        if (filters.date_from) conditions.push(`a.created_at >= (${bind(filters.date_from)}::date::timestamp AT TIME ZONE 'Europe/Moscow')`);
        if (filters.date_to) conditions.push(`a.created_at < ((${bind(filters.date_to)}::date + 1)::timestamp AT TIME ZONE 'Europe/Moscow')`);
    }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const count = await pool.query(`SELECT count(*) FROM audit_logs a ${where}`, args);
    const result = await pool.query(`
        SELECT ${columns} FROM audit_logs a ${join} ${where}
        ORDER BY a.created_at DESC, a.log_id DESC
        LIMIT ${bind(filters.limit)} OFFSET ${bind(filters.offset)}
    `, args);
    return { items: result.rows, total: Number(count.rows[0].count) };
}
