import { z } from 'zod';

const calendarDate = z.iso.date().refine(value => !value.startsWith('0000'));

export const createRentalSchema = z.object({
    car_id: z.int32().positive(),
    start_date: calendarDate,
    end_date: calendarDate,

    extras: z.array(
        z.int32().positive()
    ).refine(
        ids => new Set(ids).size === ids.length,
        {
            message: 'Duplicate extras are not allowed'
        }
    ).optional(),

    delivery_address: z.string().trim().min(1).max(500).nullish(),
    delivery_time: z.iso.time({ precision: -1 }).nullish(),

    return_address: z.string().trim().min(1).max(500).nullish(),
    return_time: z.iso.time({ precision: -1 }).nullish()

}).refine(
    data => data.end_date >= data.start_date,
    {
        message: 'End date must not be before start date',
        path: ['end_date']
    }
);

export type NewRental = z.infer<typeof createRentalSchema>

export const NewRentalRecordSchema = z.object({
    user_id: z.int32().positive(),
    car_id: z.int32().positive(),
    start_date: calendarDate,
    end_date: calendarDate,
    total_price: z.int32().positive(),

    delivery_address: z.string().trim().min(1).max(500).nullish(),
    delivery_time: z.iso.time({ precision: -1 }).nullish(),

    return_address: z.string().trim().min(1).max(500).nullish(),
    return_time: z.iso.time({ precision: -1 }).nullish()
});

export type NewRentalRecord = z.infer<typeof NewRentalRecordSchema>

export const updateRentalSchema = z.object({
    car_id: z.int32().positive(),
    start_date: calendarDate,
    end_date: calendarDate
})
    .partial()
    .strict()
    .refine(data => Object.keys(data).length > 0, {
        message: 'At least one field must be provided'
    });

export type UpdateRentalData = z.infer<typeof updateRentalSchema>;

const queryPositiveInt = z.string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.int32().positive());

const queryNonNegativeInt = z.string()
    .regex(/^(0|[1-9]\d*)$/)
    .transform(Number)
    .pipe(z.number().int().nonnegative());

const rentalStatusSchema = z.enum([
    'pending_payment',
    'payment_in_progress',
    'pending',
    'confirmed',
    'active',
    'completed',
    'cancelled',
    'rejected'
]);

export const rentalsFilterSchema = z.object({
    rental_id: queryPositiveInt.optional(),
    car_id: queryPositiveInt.optional(),
    user_id: queryPositiveInt.optional(),

    status: z.string()
        .transform(value => value.split(','))
        .pipe(z.array(rentalStatusSchema).min(1))
        .optional(),

    date_from: calendarDate.optional(),
    date_to: calendarDate.optional(),

    search: z.string().trim().min(1).max(100).optional(),

    limit: queryPositiveInt
        .pipe(z.number().max(100))
        .default(50),

    offset: queryNonNegativeInt.default(0)
}).refine(
    data => !data.date_from ||
        !data.date_to ||
        data.date_from <= data.date_to,
    {
        message: 'Invalid date range',
        path: ['date_to']
    }
)

export type RentalsFilter = z.infer<typeof rentalsFilterSchema>;