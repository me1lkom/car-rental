import { z } from 'zod';

export const createPaymentSchema = z.object({
    payment_id: z.number().int().positive(),
    rental_id: z.number().int().positive(),
    amount: z.number().int().positive(),
    idempotency_key: z.uuid(),
    return_url: z.url()
}).strict();

export type CreatePaymentData = z.infer<typeof createPaymentSchema>;

export const externalPaymentIdSchema = z.uuid();