import type { Request } from 'express';

export type AuditContext = {
    actor_type: 'user' | 'service' | 'system';
    actor_id: number | null;
    actor_role: string | null;
    request_id: string;
    log: Request['log'];
    reason?: string | undefined;
};

export const rentalActions = [
    'rental.created', 'rental.car_changed', 'rental.dates_changed', 'rental.confirmed',
    'rental.rejected', 'rental.activated', 'rental.completed', 'rental.cancelled',
    'rental.payment_started', 'rental.paid'
] as const;

export const reviewActions = [
    'review.created', 'review.resubmitted', 'review.published',
    'review.rejected', 'review.hidden', 'review.restored'
] as const;

export type AuditAction = typeof rentalActions[number] | typeof reviewActions[number]
    | 'payment.created' | 'payment.pending' | 'payment.succeeded' | 'payment.canceled'
    | 'car.created' | 'car.updated' | 'car.price_changed' | 'car.status_changed'
    | 'car.photos_changed' | 'car.deleted' | 'car.restored'
    | 'extra.created' | 'extra.updated' | 'extra.price_changed' | 'extra.pricing_changed'
    | 'user.created' | 'user.registered' | 'user.updated' | 'user.contacts_changed'
    | 'user.password_changed' | 'user.blocked' | 'user.unblocked';

export type Fields = Record<string, unknown>;
export type AuditEvent = {
    action: AuditAction;
    entity_id: number;
    old_values?: Fields;
    new_values?: Fields;
    metadata?: Fields;
};
