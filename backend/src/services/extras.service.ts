import type { AuditContext } from '../types/audit.js';
import { withAudit, diff } from './audit.service.js';
import {
    lockExtra,
    getExtras as getExtrasRepository,
    addExtra as addExtraRepository,
    getExtrasById as getExtrasByIdRepository,
    updateExtras as updateExtrasRepository
} from '../repositories/extras.repository.js';
import type {
    NewExstraRecord,
    updateExstraRecord
} from '../schemas/extra.schema.js';

export async function getExtras() {
    return await getExtrasRepository();
}

export async function addExtra(data: NewExstraRecord, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {
        const extra = await addExtraRepository(data, client);
        record({ action: 'extra.created', entity_id: extra.extra_id,
            new_values: { code: extra.code, name: extra.name, price: extra.price, pricing_type: extra.pricing_type } });
        return extra;
    });
}

export async function getExtrasById(id: number) {
    return await getExtrasByIdRepository(id);
}

export async function updateExtras(id: number, data: updateExstraRecord, ctx: AuditContext) {
    const result = await withAudit(ctx, async (client, record) => {
        const before = await lockExtra(id, client);
        const extra = await updateExtrasRepository(id, data, client);
        if (!extra) return extra;
        const name = diff(before, extra, ['name']);
        const price = diff(before, extra, ['price']);
        const type = diff(before, extra, ['pricing_type']);
        if (name) record({ action: 'extra.updated', entity_id: id, ...name });
        if (price) record({ action: 'extra.price_changed', entity_id: id, ...price });
        if (type) record({ action: 'extra.pricing_changed', entity_id: id, ...type });
        return extra;
    });

    if (!result) {
        return {
            ok: false,
            reason: 'EXSTRA_NOT_FOUND'
        } as const;
    }

    return {
        ok: true,
        data: result
    } as const;
}