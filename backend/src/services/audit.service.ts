import type { PoolClient } from 'pg';
import { withTransaction } from '../db/transaction.js';
import { insertAudit, listAudit, getAudit } from '../repositories/audit.repository.js';
import type { AuditFilter } from '../schemas/audit.schema.js';
import type { AuditContext, AuditEvent, Fields } from '../types/audit.js';

export { getAudit };

export async function auditPage(filters: AuditFilter, rentalId?: number) {
    const result = await listAudit(filters, rentalId);
    if (!result) return null;
    const { items, total } = result;
    const { limit, offset } = filters;
    return { items, pagination: { total, limit, offset, has_more: offset + items.length < total } };
}

// Передавать только явный список разрешённых полей, никогда не копировать всю строку БД.
export function diff(before: Fields, after: Fields, keys: string[]) {
    const old_values: Fields = {};
    const new_values: Fields = {};
    for (const key of keys) {
        if (before[key] === after[key]) continue;
        if (before[key] !== undefined) old_values[key] = before[key];
        new_values[key] = after[key];
    }
    return Object.keys(new_values).length ? { old_values, new_values } : null;
}

function summary(ctx: AuditContext, event: AuditEvent) {
    return {
        actor_type: ctx.actor_type, actor_id: ctx.actor_id,
        ...(event.action.startsWith('review.') && event.metadata?.reason_code
            ? { reason_code: event.metadata.reason_code } : {}),
        actor_role: ctx.actor_role, action: event.action, entity_id: event.entity_id,
        entity_type: event.action.split('.')[0], changed_fields: [
            ...Object.keys(event.new_values ?? {}),
            ...(Array.isArray(event.metadata?.changed_fields) ? event.metadata.changed_fields : [])
        ]
    };
}

export async function withAudit<T>(
    ctx: AuditContext,
    operation: (client: PoolClient, record: (event: AuditEvent) => void) => Promise<T>,
    beforeCommit?: () => void
): Promise<T> {
    const events: AuditEvent[] = [];
    let writing: AuditEvent | undefined;
    const result = await withTransaction(async client => {
        const value = await operation(client, event => events.push(event));
        for (const event of events) {
            writing = event;
            await insertAudit(client, ctx, event);
            writing = undefined;
        }
        return value;
    }, (error, rolledBack, committing) => {
        if (writing) {
            const code = error instanceof Error && 'code' in error ? error.code : undefined;
            ctx.log.error({ ...summary(ctx, writing), event: 'audit.write_failed',
                db_error_code: code, transaction_status: rolledBack ? 'rolled_back' : 'unknown' });
        }
        if (!rolledBack) ctx.log.error({ event: committing ? 'transaction.outcome_unknown' : 'transaction.rollback_failed' });
    }, beforeCommit);
    for (const event of events) ctx.log.info({ ...summary(ctx, event), event: 'audit.committed' });
    return result;
}
