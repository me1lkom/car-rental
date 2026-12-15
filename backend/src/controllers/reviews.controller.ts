import { pagination } from '../schemas/audit.schema.js';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { HttpError } from '../middleware/error-handler.js';
import * as schema from '../schemas/reviews.schema.js';
import * as service from '../services/reviews.service.js';
import { auditContext } from '../utils/audit-context.js';

function parse<T>(shape: z.ZodType<T>, input: unknown): T {
    const result = shape.safeParse(input);
    if (!result.success) throw new HttpError(400, 'Invalid review request', result.error.issues.map(i => i.path));
    return result.data;
}

export async function create(req: Request, res: Response) {
    const data = parse(schema.createReview, req.body);
    res.status(201).json(await service.create(data, auditContext(req)));
}

export async function mine(req: Request, res: Response) {
    res.json(await service.mine(req.user!.user_id, parse(schema.myFilters, req.query)));
}

export async function detail(req: Request, res: Response) {
    res.json(await service.detail(parse(schema.reviewId, req.params.id), req.user!));
}

export async function resubmit(req: Request, res: Response) {
    const id = parse(schema.reviewId, req.params.id);
    res.json(await service.resubmit(id, parse(schema.resubmit, req.body), auditContext(req)));
}

export async function queue(req: Request, res: Response) {
    res.json(await service.queue(parse(schema.staffFilters, req.query)));
}

export async function history(req: Request, res: Response) {
    res.json(await service.history(parse(schema.reviewId, req.params.id), parse(pagination, req.query)));
}

export function moderate(operation: service.Operation) {
    return async (req: Request, res: Response) => {
        const id = parse(schema.reviewId, req.params.id);
        const negative = operation === 'reject' || operation === 'hide';
        const data = negative ? parse(schema.negativeDecision, req.body) : parse(schema.decision, req.body);
        const ctx = auditContext(req, negative ? 'required' : undefined);
        res.json(await service.moderate(id, operation, data, ctx));
    };
}

export async function published(req: Request, res: Response) {
    res.json(await service.published(parse(schema.reviewId, req.params.id), parse(schema.publicFilters, req.query)));
}
