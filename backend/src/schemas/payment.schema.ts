import { z } from 'zod';

export const createPaymentSchema = z.object({
    "rental_id": z.number().int().positive(),
})

export type CreatePayment = z.infer<typeof createPaymentSchema>


export const NewPaymentSchema = createPaymentSchema.extend({
    "amount": z.number().int().positive(),
    "status": z.enum([
        'creating'
    ])
})

export type NewPayment = z.infer<typeof NewPaymentSchema>


export const paymentResponseSchema = z.object({
    rental_id: z.number().int().positive(),
    amount: z.string(),
    currency: z.literal('RUB'),
    payment_id: z.number().int().positive(),
    external_payment_id: z.uuid(),
    status: z.enum([
        'pending',
        'waiting_for_capture',
        'succeeded',
        'canceled'
    ]),
    confirmation_url: z.url().nullable()
})

export type PaymentResponse = z.infer<typeof paymentResponseSchema>


export const paymentStatusSchema = z.object({
    payment_id: z.number().int().positive(),
    rental_id: z.number().int().positive(),
    external_payment_id: z.uuid(),

    status: z.enum([
        'succeeded',
        'canceled'
    ]),

    amount: z.string().regex(/^(0|[1-9]\d*)\.\d{2}$/),
    currency: z.literal('RUB')
}).strict();

export type PaymentStatusData = z.infer<typeof paymentStatusSchema>;