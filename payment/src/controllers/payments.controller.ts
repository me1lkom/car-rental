
import type { Request, Response } from "express";
import {
    createPaymentSchema,
    externalPaymentIdSchema
} from '../schemas/payments.schema.js'
import {
    createPayment as createPaymentService,
    checkPaymentStatus as checkPaymentStatusService
} from '../services/payment.service.js'
import { sendError } from "../middleware/error-handler.js";


export async function createPayment(req: Request, res: Response) {
    const validation = createPaymentSchema.safeParse(req.body);


    if (!validation.success) {
        return sendError(res, 400, 'Invаlid payment data', validation.error.issues)
    }

    const result = await createPaymentService(validation.data);

    return res.status(200).json(result);
}

export async function checkPaymentStatus(req: Request, res: Response) {
    const validation = externalPaymentIdSchema.safeParse(req.params.id);

    if (!validation.success) {
        return sendError(res, 400, 'Invalid payment id')
    }

    const result = await checkPaymentStatusService(validation.data);

    if (!result) {
        return sendError(res, 404, 'Payment not found')
    }

    return res.status(200).json(result);
}