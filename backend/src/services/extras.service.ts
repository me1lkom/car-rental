import {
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

export async function addExtra(data: NewExstraRecord) {
    return await addExtraRepository(data);
}

export async function getExtrasById(id: number) {
    return await getExtrasByIdRepository(id);
}

export async function updateExtras(id: number, data: updateExstraRecord) {
    const result = await updateExtrasRepository(id, data);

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