import { z } from 'zod';
import { externalPaymentIdSchema } from './payments.schema.js';

export const yooKassaWebhookSchema = z.object({
    type: z.literal('notification'),

    event: z.enum([
        'payment.succeeded',
        'payment.canceled'
    ]),

    object: z.object({
        id: externalPaymentIdSchema,

        status: z.enum([
            'succeeded',
            'canceled'
        ])
    })
})

export type YooKassaWebhookData = z.infer<typeof yooKassaWebhookSchema>;