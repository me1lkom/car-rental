
import { z } from 'zod';

const calendarDate = z.iso.date().refine(value => !value.startsWith('0000'));

const attributeIdSchema = z.int32().positive();

export const createCarSchema = z.object({
    license_plate: z.string().min(1).max(20),
    brand: z.string().min(1).max(50),
    model: z.string().min(1).max(50),
    year: z.int32(),

    body_type_id: attributeIdSchema,
    drive_type_id: attributeIdSchema,
    rental_class_id: attributeIdSchema,
    transmission_id: attributeIdSchema,
    fuel_type_id: attributeIdSchema,

    seats: z.number().int().min(2).max(9),
    doors: z.number().int().min(2).max(6),

    image_url: z.string().max(255).optional(),
    description: z.string().max(500).optional(),
    price_per_day: z.int32().positive(),
    status: z.string().min(1).max(30)
});
export type NewCar = z.infer<typeof createCarSchema>;

export const updateCarSchema = createCarSchema.partial();
export type UpdateCar = z.infer<typeof updateCarSchema>;

const queryPositiveInt = z.string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.int32().positive());

const queryNonNegativeInt = z.string()
    .regex(/^(0|[1-9]\d*)$/)
    .transform(Number)
    .pipe(z.number().int().nonnegative());

export const carsFilterSchema = z.object({
    car_id: queryPositiveInt.optional(),

    brand: z.string().min(1).max(50).optional(),
    model: z.string().min(1).max(50).optional(),
    year: queryPositiveInt.optional(),
    status: z.string().min(1).max(30).optional(),

    body_type_id: queryPositiveInt.optional(),
    drive_type_id: queryPositiveInt.optional(),
    rental_class_id: queryPositiveInt.optional(),
    transmission_id: queryPositiveInt.optional(),
    fuel_type_id: queryPositiveInt.optional(),

    seats: z.string()
        .transform(Number)
        .pipe(z.number().int().min(2).max(9))
        .optional(),

    doors: z.string()
        .transform(Number)
        .pipe(z.number().int().min(2).max(6))
        .optional(),

    limit: queryPositiveInt
        .pipe(z.number().max(100))
        .default(20),

    offset: queryNonNegativeInt
        .default(0),

    search: z.string().trim().min(1).max(100).optional(),

    date_from: calendarDate.optional(),
    date_to: calendarDate.optional(),

    deleted: z.enum(['true', 'false'])
        .transform(value => value === 'true')
        .optional(),
}).refine(
    data =>
        (data.date_from === undefined) ===
        (data.date_to === undefined),
    {
        message: 'Both dates must be provided',
        path: ['date_to']
    }
).refine(
    data =>
        !data.date_from ||
        !data.date_to ||
        data.date_from <= data.date_to,
    {
        message: 'Invalid date range',
        path: ['date_to']
    }
);

export type CarsFilter = z.infer<typeof carsFilterSchema>;