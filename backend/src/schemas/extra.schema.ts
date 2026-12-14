import { z } from 'zod';

export const newExstraSchema = z.object({
    code: z.string().min(1).max(32),
    name: z.string().min(1).max(100),

    price: z.number().int().positive().nonnegative().max(200000),
    pricing_type: z.enum([
        'fixed',
        'per_day'
    ])
});

export type NewExstraRecord = z.infer<typeof newExstraSchema>;


export const updateExstraSchema = newExstraSchema
    .omit({ code: true })
    .partial()
    .strict()
    .refine(data => Object.keys(data).length > 0, {
        message: 'At least one field must be provided'
    });

export type updateExstraRecord = z.infer<typeof updateExstraSchema>;