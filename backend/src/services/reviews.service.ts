import { HttpError } from '../middleware/error-handler.js';
import * as repo from '../repositories/reviews.repository.js';
import { getRentalForUpdate } from '../repositories/rentals.repository.js';
import type { Decision, PublicFilters, ReviewContent, StaffFilters } from '../schemas/reviews.schema.js';
import type { AuditContext } from '../types/audit.js';
import { diff, withAudit } from './audit.service.js';

export function mine(userId: number, filters: StaffFilters) {
    return repo.list(filters, userId);
}

export async function detail(id: number, user: NonNullable<Express.Request['user']>) {
    const staff = user.role === 'manager' || user.role === 'admin';
    const review = await repo.detail(id, staff ? undefined : user.user_id);
    if (!review) throw new HttpError(404, 'Review not found');
    return review;
}

export function create(data: ReviewContent & { rental_id: number }, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {
        // Блокировка общая с исправлением дат завершённой аренды.
        const rental = await getRentalForUpdate(data.rental_id, client);
        if (!rental || rental.user_id !== ctx.actor_id) throw new HttpError(404, 'Rental not found');
        if (rental.status_code !== 'completed') throw new HttpError(409, 'Rental is not completed');
        const id = await repo.insertReview(client, rental.rental_id, data);
        if (!id) throw new HttpError(409, 'Review already exists');
        record({
            action: 'review.created', entity_id: id,
            new_values: { status: 'pending', rating: data.rating },
            metadata: { rental_id: rental.rental_id, car_id: rental.car_id }
        });
        return repo.detail(id, rental.user_id, client);
    });
}

export function resubmit(id: number, data: ReviewContent & { version: number }, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {
        const before = await repo.lockReview(client, id);
        if (!before || before.user_id !== ctx.actor_id) throw new HttpError(404, 'Review not found');
        if (before.status !== 'rejected' || before.version !== data.version) {
            throw new HttpError(409, 'Review status or version conflict');
        }
        const commentChanged = before.comment !== data.comment;
        if (!commentChanged && before.rating === data.rating) {
            throw new HttpError(400, 'Change the rating or comment before resubmitting');
        }
        await repo.resubmit(client, id, data);
        record({
            action: 'review.resubmitted', entity_id: id,
            ...diff(before, { status: 'pending', rating: data.rating }, ['status', 'rating']),
            metadata: { rental_id: before.rental_id, car_id: before.car_id, comment_changed: commentChanged }
        });
        return repo.detail(id, before.user_id, client);
    });
}

export function queue(filters: StaffFilters) {
    return repo.list(filters);
}

export async function history(id: number, filters: { limit: number; offset: number }) {
    const result = await repo.history(id, filters);
    if (!result) throw new HttpError(404, 'Review not found');
    return result;
}

const transitions = {
    publish: { from: 'pending', to: 'published', action: 'review.published' },
    reject: { from: 'pending', to: 'rejected', action: 'review.rejected' },
    hide: { from: 'published', to: 'hidden', action: 'review.hidden' },
    restore: { from: 'hidden', to: 'published', action: 'review.restored' }
} as const;

export type Operation = keyof typeof transitions;

export function moderate(id: number, operation: Operation, data: Decision, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {
        const before = await repo.lockReview(client, id);
        if (!before) throw new HttpError(404, 'Review not found');
        if (!ctx.actor_id || before.user_id === ctx.actor_id) {
            throw new HttpError(403, 'Cannot moderate own review');
        }
        const { from, to, action } = transitions[operation];
        if (before.status !== from || before.version !== data.version) {
            throw new HttpError(409, 'Review status or version conflict');
        }
        const reasonCode = 'reason_code' in data ? data.reason_code : undefined;
        await repo.moderate(client, id, to, ctx.actor_id, reasonCode, ctx.reason);
        record({
            action, entity_id: id, old_values: { status: from }, new_values: { status: to },
            metadata: { rental_id: before.rental_id, car_id: before.car_id, reason_code: reasonCode }
        });
        return repo.detail(id, undefined, client);
    });
}

export async function published(carId: number, filters: PublicFilters) {
    const result = await repo.published(carId, filters);
    if (!result) throw new HttpError(404, 'Car not found');
    return result;
}
