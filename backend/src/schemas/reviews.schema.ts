import { z } from 'zod';
import { pagination, reasonSchema } from './audit.schema.js';

export const reviewId = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int32().positive());
const rating = z.int().min(1).max(5);
const content = z.strictObject({
    rating,
    comment: z.string().trim().refine(value => {
        const length = Array.from(value).length;
        return length >= 10 && length <= 1000 && !value.includes('\0');
    })
});
export const createReview = content.extend({ rental_id: z.int32().positive() });
export const decision = z.strictObject({ version: z.int32().positive() });
export const resubmit = content.extend(decision.shape);
export const reasonCodes = ['insults', 'personal_data', 'spam', 'advertising', 'off_topic',
    'inappropriate', 'moderation_error'] as const;
export const negativeDecision = decision.extend({
    reason_code: z.enum(reasonCodes),
    reason: reasonSchema.refine(value => !value.includes('\0'))
});
export const myFilters = pagination.extend({
    status: z.enum(['pending', 'published', 'rejected', 'hidden']).optional()
});
export const staffFilters = myFilters.extend({
    user_id: reviewId.optional(), rental_id: reviewId.optional(), car_id: reviewId.optional(),
    moderated_by: reviewId.optional(), rating: reviewId.pipe(rating).optional()
});
export const publicFilters = pagination.extend({
    rating: reviewId.pipe(rating).optional(),
    sort: z.enum(['newest', 'oldest', 'rating_desc', 'rating_asc']).default('newest')
});
export type ReviewContent = z.infer<typeof content>;
export type StaffFilters = z.infer<typeof staffFilters>;
export type PublicFilters = z.infer<typeof publicFilters>;
export type Decision = z.infer<typeof decision> | z.infer<typeof negativeDecision>;
