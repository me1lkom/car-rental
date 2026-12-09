import { z } from 'zod';
import { getYooKassaConfig } from '../config/yookassa.config.js';
import { HttpError } from "../middleware/error-handler.js";

const paymentResponseSchema = z.object({
    id: z.string().min(1),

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
        payment_id: z.string(),
        rental_id: z.string()
    }),

    confirmation: z.object({
        confirmation_url: z.url().optional()
    }).optional()
});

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

    const response = await fetch(`${apiUrl}/payments`, {
        method: 'POST',

        headers: {
            'Authorization': `Basic ${credentials}`,
            'Idempotence-Key': idempotencyKey,
            'Content-Type': 'application/json'
        },

        body: JSON.stringify(payload),

        signal: AbortSignal.timeout(40000)
    });

    if (!response.ok) {
        console.error(`YooKassa API error: HTTP ${response.status}`);

        throw new HttpError(502, 'YooKassa API error');
    }

    const data = await response.json();

    return paymentResponseSchema.parse(data);
}

export async function checkPaymentStatusYooKassa(id: string) {

    const { credentials, apiUrl } = prepYooKassaConfig();

    const response = await fetch(`${apiUrl}/payments/${id}`, {
        method: 'GET',

        headers: {
            'Authorization': `Basic ${credentials}`,
        },

        signal: AbortSignal.timeout(40000)
    });

    if (response.status == 404) {
        return null;
    }

    if (!response.ok) {
        console.error(`YooKassa API error: HTTP ${response.status}`);

        throw new HttpError(502, 'YooKassa API error');
    }

    const data = await response.json();

    return paymentResponseSchema.parse(data);
}