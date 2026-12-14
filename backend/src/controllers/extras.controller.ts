import { auditContext } from '../utils/audit-context.js';
import type { Request, Response } from 'express';
import {
    getExtras as getExtrasService,
    addExtra as addExtraService,
    getExtrasById as getExtrasByIdService,
    updateExtras as updateExtrasService
} from '../services/extras.service.js';
import { sendError } from '../middleware/error-handler.js';
import { checkId } from "../utils/check-id.js";
import {
    newExstraSchema,
    updateExstraSchema
} from '../schemas/extra.schema.js';


export async function getExtras(req: Request, res: Response) {
    const result = await getExtrasService();

    return res.status(200).json(result);
}

export async function addExtra(req: Request, res: Response) {
    const validation = newExstraSchema.safeParse(req.body);

    if (!validation.success) {
        return sendError(
            res,
            400,
            'Invalid exstra data.',
            validation.error.issues
        );
    }

    const result = await addExtraService(validation.data, auditContext(req));

    return res.status(201).json(result);
}

export async function getExtrasById(req: Request, res: Response) {
    const id = checkId(req.params.id);

    if (!id) {
        return sendError(
            res,
            400,
            'Invalid extra id.'
        )
    }

    const result = await getExtrasByIdService(id)

    if (!result) {
        return sendError(
            res,
            404,
            'Extra not found.'
        )
    }

    return res.status(200).json(result);
}

export async function updateExtras(req: Request, res: Response) {
    const id = checkId(req.params.id);

    if (!id) {
        return sendError(
            res,
            400,
            'Invalid extra id.'
        )
    }

    const validation = updateExstraSchema.safeParse(req.body);

    if (!validation.success) {
        return sendError(
            res,
            400,
            'Invalid exstra data.',
            validation.error.issues
        );
    }

    const result = await updateExtrasService(id, validation.data, auditContext(req));

    if (!result.ok) {
        return sendError(res, 404, 'Extra not found');
    }

    return res.status(200).json(result.data);
}