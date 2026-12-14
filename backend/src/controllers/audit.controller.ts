import type { Request, Response } from 'express';
import { auditFilter, pagination } from '../schemas/audit.schema.js';
import { auditPage, getAudit } from '../services/audit.service.js';
import { sendError } from '../middleware/error-handler.js';
import { checkId } from '../utils/check-id.js';

export async function list(req: Request, res: Response) {
    const filters = auditFilter.safeParse(req.query);
    if (!filters.success) return sendError(res, 400, 'Invalid audit filters');
    return res.json(await auditPage(filters.data));
}

export async function detail(req: Request, res: Response) {
    const id = String(req.params.id);
    if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) {
        return sendError(res, 400, 'Invalid audit id');
    }
    const entry = await getAudit(id);
    return entry ? res.json(entry) : sendError(res, 404, 'Audit entry not found');
}

export async function history(req: Request, res: Response) {
    const id = checkId(req.params.id);
    const page = pagination.safeParse(req.query);
    if (!id || id > 2147483647 || !page.success) return sendError(res, 400, 'Invalid history request');
    const result = await auditPage(page.data, id);
    return result ? res.json(result) : sendError(res, 404, 'Rental not found');
}
