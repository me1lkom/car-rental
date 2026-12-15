import { z } from 'zod';

const positive = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int32().positive());
const date = z.iso.date().refine(value => !value.startsWith('0000'));
export const pagination = z.object({
    limit: positive.pipe(z.number().max(100)).default(50),
    offset: z.string().regex(/^\d+$/).transform(Number).pipe(z.int32().nonnegative()).default(0)
}).strict();

export const auditFilter = pagination.extend({
    actor_id: positive.optional(),
    actor_role: z.enum(['client','manager','admin']).optional(),
    actor_type: z.enum(['user','service','system']).optional(),
    entity_id: positive.optional(),
    entity_type: z.enum(['car','extra','user','payment','rental','review']).optional(),
    action: z.string().max(100).optional(),
    request_id: z.uuid().optional(),
    date_from: date.optional(),
    date_to: date.optional()
}).refine(f => !f.date_from || !f.date_to || f.date_from <= f.date_to);

export type AuditFilter = z.infer<typeof auditFilter>;
export const reasonSchema = z.string().trim().min(1).max(500);
