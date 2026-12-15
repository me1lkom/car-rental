import { request } from './request.js';
import { z } from 'zod';
import { getYooKassaConfig } from '../config/yookassa.config.js';
import { HttpError } from "../middleware/error-handler.js";

const paymentResponseSchema = z.object({
    id: z.uuid(),

    status: z.enum([
        'pending',
        'waiting_for_capture',
        'succeeded',
        'canceled'
    ]),

    amount: z.object({
        value: z.string(),
        currency: z.string()
    }),

    metadata: z.object({
        payment_id: z.string().regex(/^[1-9]\d*$/),
        rental_id: z.string().regex(/^[1-9]\d*$/)
    }),

    confirmation: z.object({
        confirmation_url: z.url().optional()
    }).optional()
});

function parsePayment(data: unknown) {
    const result = paymentResponseSchema.safeParse(data);
    if (!result.success) throw new HttpError(502, 'Invalid YooKassa response');
    return result.data;
}

function prepYooKassaConfig() {
    const { shopId, secretKey, apiUrl } = getYooKassaConfig();

    const credentials = Buffer
        .from(`${shopId}:${secretKey}`)
        .toString('base64');

    const data = {
        credentials, apiUrl
    }
    return data
}

export async function createYooKassaPayment(
    payload: object,
    idempotencyKey: string
) {
    const { credentials, apiUrl } = prepYooKassaConfig();

    const response = await request(`${apiUrl}/payments`, {
        method: 'POST',

        headers: {
            'Authorization': `Basic ${credentials}`,
            'Idempotence-Key': idempotencyKey,
            'Content-Type': 'application/json'
        },

        body: JSON.stringify(payload),

        signal: AbortSignal.timeout(40000)
    }, true);

    if (response.status === 504) throw new HttpError(504, 'YooKassa timeout');
    if (!response.ok) {
        console.error(`YooKassa API error: HTTP ${response.status}`);

        throw new HttpError(502, 'YooKassa API error');
    }

    return parsePayment(response.data);
}

export async function checkPaymentStatusYooKassa(id: string) {

    const { credentials, apiUrl } = prepYooKassaConfig();

    const response = await request(`${apiUrl}/payments/${id}`, {
        method: 'GET',

        headers: {
            'Authorization': `Basic ${credentials}`,
        },

        signal: AbortSignal.timeout(40000)
    }, true);

    if (response.status == 404) {
        return null;
    }

    if (response.status === 504) throw new HttpError(504, 'YooKassa timeout');
    if (!response.ok) {
        console.error(`YooKassa API error: HTTP ${response.status}`);

        throw new HttpError(502, 'YooKassa API error');
    }

    const payment = parsePayment(response.data);
    if (payment.id !== id) throw new HttpError(502, 'Unexpected payment id');
    return payment;
}
