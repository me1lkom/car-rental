import type { Request, Response } from 'express';
import { yooKassaWebhookSchema } from '../schemas/webhooks.schema.js';
import {
    handleYooKassaWebhook as handleYooKassaWebhookService
} from '../services/webhooks.service.js';
import { sendError } from "../middleware/error-handler.js";


export async function handleYooKassaWebhook(req: Request, res: Response) {

    const validation = yooKassaWebhookSchema.safeParse(req.body);

    if (!validation.success) {
        return sendError(res, 400, 'Invalid webhook data', validation.error.issues)
    }

    const result = await handleYooKassaWebhookService(validation.data, res.locals.requestId);

    if (result === 'not_found') {
        return sendError(res, 404, 'Payment not found')
    }

    if (result === 'status_mismatch') {
        return sendError(res, 409, 'Payment status mismatch')
    }

    return res.status(200).end();
}