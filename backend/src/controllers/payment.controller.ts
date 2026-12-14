import { auditContext } from '../utils/audit-context.js';
import type { Request, Response } from "express";
import {
    createPayment as createPaymentService,
    getPaymentById as getPaymentByIdService
} from '../services/payment.service.js';
import { createPaymentSchema } from '../schemas/payment.schema.js';
import { sendError } from '../middleware/error-handler.js';
import {
    processPaymentStatus as processPaymentStatusService
} from '../services/payment.service.js';
import { paymentStatusSchema } from '../schemas/payment.schema.js';
import { checkId } from '../utils/check-id.js';


export async function createPayment(req: Request, res: Response) {
    if (!req.user) {
        return sendError(res, 401, 'Unauthorized');
    }

    const user_id: number = req.user.user_id;

    const validations = createPaymentSchema.safeParse(req.body);

    if (!validations.success) {
        return sendError(
            res,
            400,
            'Invalid payment data',
            validations.error.issues
        );
    }

    const result = await createPaymentService({
        ...validations.data,
        user_id
    }, auditContext(req))

    if (!result.ok) {
        switch (result.reason) {
            case 'RENTAL_ERROR':
                return sendError(res, 404, 'Rental not found');

            case 'PAYMENT_SERVICE_ERROR':
                return sendError(res, 502, 'Payment service unavailable');

            case 'INVALID_PAYMENT_RESPONSE':
                return sendError(res, 502, 'Payment service invalid response');

            case 'PAYMENT_ID_MISMATCH':
                return sendError(res, 502, 'Payment not found');

            case 'UNEXPECTED_PAYMENT_STATE':
                return sendError(res, 409, 'Payment unavailable');

            case 'PAYMENT_UPDATE_ERROR':
                return sendError(res, 500, 'Payment unavailable');
        }
    }

    return res.status(result.reused ? 200 : 201).json(result.data);
}

export async function processPaymentStatus(
    req: Request,
    res: Response
) {
    const validation = paymentStatusSchema.safeParse(req.body);

    if (!validation.success) {
        return sendError(
            res,
            400,
            'Invalid payment status data',
            validation.error.issues
        );
    }

    await processPaymentStatusService(validation.data, { ...auditContext(req), actor_type: 'service' });

    return res.status(200).end();
}

export async function getPaymentById(req: Request, res: Response) {
    if (!req.user) {
        return sendError(res, 401, 'Unauthorized');
    }

    const id = checkId(req.params.id);

    if (!id) {
        return sendError(res, 400, 'Invalid payment id');
    }

    const result = await getPaymentByIdService(
        id,
        req.user.user_id
    );

    if (!result) {
        return sendError(res, 404, 'Payment not found');
    }

    return res.status(200).json(result);
}