import { hasReview } from '../repositories/reviews.repository.js';
import {
    getRentals as getRentalsRepository,
    getRentalById as getRentalByIdRepository,
    getUserRentalById as getUserRentalByIdRepository,
    getCarForUpdate as getCarForUpdateRepository,
    findConflictingRentals as findConflictingRentalsRepository,
    createRental as createRentalRepository,
    addRentalExtras,
    getCarsForRentalEdit,
    hasCompletedOverlap,
    updateRentalStatus as updateRentalStatusRepository,
    updateRentalManager as updateRentalManagerRepository,
    updateRental as updateRentalRepository,
    getRentalForUpdate as getRentalForUpdateRepository
} from '../repositories/rentals.repository.js';
import type { NewRental, NewRentalRecord, UpdateRentalData, RentalsFilter } from '../schemas/rentals.schema.js'
import { getExtrasByIds } from '../repositories/extras.repository.js';
import { getSucceededPaymentAmount } from '../repositories/payment.repository.js';
import type { AuditContext, AuditAction } from '../types/audit.js';
import { withAudit, diff } from './audit.service.js';


export async function getRentals(filters: RentalsFilter) {
    const result = await getRentalsRepository(filters);

    return {
        items: result.rentals,
        pagination: {
            total: result.total,
            limit: filters.limit,
            offset: filters.offset,
            has_more: filters.offset + result.rentals.length < result.total
        }
    };
}

export async function getMyRentals(filters: RentalsFilter) {
    const result = await getRentalsRepository(filters, true);

    return {
        items: result.rentals,
        pagination: {
            total: result.total,
            limit: filters.limit,
            offset: filters.offset,
            has_more: filters.offset + result.rentals.length < result.total
        }
    };
}

export async function getRentalById(rental_id: number, role: string, user_id: number) {
    const rental = role === 'admin' || role === 'manager'
        ? await getRentalByIdRepository(rental_id)
        : await getUserRentalByIdRepository(rental_id, user_id);

    if (!rental) {
        return {
            ok: false,
            reason: 'RENTAL_NOT_FOUND'
        } as const;
    }

    if (rental.user.user_id !== user_id) {
        delete rental.can_review;
        delete rental.review;
    }

    return {
        ok: true,
        rental
    } as const;
}

export function calculateRentalPrice(
    pricePerDay: number,
    start_date: string,
    end_date: string,
    extras: { price: number; pricing_type: 'fixed' | 'per_day' }[] = []
) {
    const startTime = Date.parse(start_date);
    const endTime = Date.parse(end_date);

    if (!Number.isFinite(startTime) ||
        !Number.isFinite(endTime) ||
        endTime < startTime) {
        throw new Error('Invalid rental dates');
    }

    const millisecondsPerDay = 24 * 60 * 60 * 1000;

    const totalDays = Math.round(
        (endTime - startTime) / millisecondsPerDay
    ) + 1;

    let total = totalDays * pricePerDay;
    for (const extra of extras) {
        total += extra.pricing_type === 'per_day' ? extra.price * totalDays : extra.price;
    }

    return total;
}

function todayInMoscow() {
    return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' });
}

export async function createRental(user_id: number, rental: NewRental, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {

        // проверка начальной даты
        const today = todayInMoscow();
        if (rental.start_date < today) {
            return {
                ok: false,
                reason: 'INCORRECT_START_DATE'
            } as const;
        }

        // проверка авто и брокировка
        const car = await getCarForUpdateRepository(rental.car_id, client);

        if (!car) {
            return {
                ok: false,
                reason: 'CAR_NOT_FOUND'
            } as const;
        }

        if (car.status !== 'available') {
            return {
                ok: false,
                reason: 'CAR_UNAVAILABLE'
            } as const;
        }

        // проверка конфликта времён брони с другими
        const conflict = await findConflictingRentalsRepository(
            rental.car_id,
            rental.start_date,
            rental.end_date,
            client
        );

        if (conflict) {
            return {
                ok: false,
                reason: 'DATES_UNAVAILABLE'
            } as const;
        }

        const extraIds = rental.extras ?? [];
        const extras = extraIds.length ? await getExtrasByIds(extraIds, client) : [];

        if (extras.length !== extraIds.length) {
            return { ok: false, reason: 'EXTRA_NOT_FOUND' } as const;
        }

        const delivery = extras.some(extra => extra.code === 'delivery');
        const pickup = extras.some(extra => extra.code === 'return_delivery');

        if (delivery && (!rental.delivery_address || !rental.delivery_time)) {
            return { ok: false, reason: 'DELIVERY_REQUIRED' } as const;
        }

        if (pickup && (!rental.return_address || !rental.return_time)) {
            return { ok: false, reason: 'RETURN_REQUIRED' } as const;
        }

        // расчёт стоимости
        const totalCost = calculateRentalPrice(
            car.price_per_day,
            rental.start_date,
            rental.end_date,
            extras
        );

        if (totalCost > 2147483647) {
            return { ok: false, reason: 'PRICE_OVERFLOW' } as const;
        }

        const data: NewRentalRecord = {
            user_id: user_id,
            car_id: rental.car_id,
            start_date: rental.start_date,
            end_date: rental.end_date,
            delivery_address: delivery ? rental.delivery_address : null,
            delivery_time: delivery ? rental.delivery_time : null,
            return_address: pickup ? rental.return_address : null,
            return_time: pickup ? rental.return_time : null,
            total_price: totalCost
        }

        const result = await createRentalRepository(
            data,
            client
        );

        if (extraIds.length) {
            await addRentalExtras(result.rental_id, extraIds, client);
        }

        record({
            action: 'rental.created', entity_id: result.rental_id,
            new_values: { car_id: result.car_id, start_date: result.start_date, end_date: result.end_date,
                total_price: result.total_price, extras: extraIds, status: 'pending_payment' }
        });
        return {
            ok: true,
            rental: { ...result, extras }
        } as const;
    })
}

// Изменение статуса аренды
async function changeRentalStatus(
    rentalId: number, expected: string[], status: string, action: AuditAction, ctx: AuditContext
) {
    return withAudit(ctx, async (client, record) => {
        const before = await getRentalForUpdateRepository(rentalId, client);
        if (!before) return { ok: false, reason: 'RENTAL_NOT_FOUND' } as const;

        const early = (status === 'active' || status === 'completed') && before.start_date > todayInMoscow();
        const cancelActive = status === 'cancelled' && before.status_code === 'active';
        const demoOverride = early || cancelActive;
        if (demoOverride && !(ctx.actor_role === 'admin' && process.env.RENTAL_DEMO_MODE === 'true'
            && process.env.NODE_ENV !== 'production')) {
            return { ok: false, reason: 'INVALID_RENTAL_STATUS' } as const;
        }

        const rental = await updateRentalStatusRepository(rentalId, expected, status, client);
        if (!rental) return { ok: false, reason: 'INVALID_RENTAL_STATUS' } as const;
        record({ action, entity_id: rentalId,
            old_values: { status: before.status_code }, new_values: { status },
            ...(demoOverride ? { metadata: { demo_override: true } } : {}) });
        return { ok: true, rental } as const;
    });
}

export async function confirmRental(rentalId: number, ctx: AuditContext) {
    const expectedStatuses = ['pending']
    const newStatus = 'confirmed'
    return changeRentalStatus(
        rentalId,
        expectedStatuses,
        newStatus, 'rental.confirmed', ctx
    );
}

export async function rejectRental(rentalId: number, ctx: AuditContext) {
    const expectedStatuses = ['pending', 'confirmed']
    const newStatus = 'rejected'
    return changeRentalStatus(
        rentalId,
        expectedStatuses,
        newStatus, 'rental.rejected', ctx
    );
}

export async function activateRental(rentalId: number, ctx: AuditContext) {
    const expectedStatuses = ['confirmed']
    const newStatus = 'active'
    return changeRentalStatus(
        rentalId,
        expectedStatuses,
        newStatus, 'rental.activated', ctx
    );
}

export async function completeRental(rentalId: number, ctx: AuditContext) {
    const expectedStatuses = ['active']
    const newStatus = 'completed'
    return changeRentalStatus(
        rentalId,
        expectedStatuses,
        newStatus, 'rental.completed', ctx
    );
}

export async function cancelRental(rentalId: number, ctx: AuditContext) {
    const expectedStatuses = [
        'pending_payment',
        'pending',
        'confirmed',
        'active'
    ];
    const newStatus = 'cancelled';
    return changeRentalStatus(
        rentalId,
        expectedStatuses,
        newStatus, 'rental.cancelled', ctx
    );
}

// Изменение аренды

export async function updateRentalAdmin(
    rentalId: number,
    data: UpdateRentalData,
    ctx: AuditContext
) {
    return updateRentalService(rentalId, data, false, ctx);
}

export async function updateRentalManager(
    rentalId: number,
    data: UpdateRentalData,
    ctx: AuditContext
) {
    return updateRentalService(rentalId, data, true, ctx);
}

async function updateRentalService(
    rentalId: number,
    data: UpdateRentalData,
    managerRestrictions: boolean,
    ctx: AuditContext
) {
    return withAudit(ctx, async (client, record) => {
        const rental = await getRentalForUpdateRepository(
            rentalId,
            client
        );

        if (!rental) {
            return {
                ok: false,
                reason: 'RENTAL_NOT_FOUND'
            } as const;
        }

        const denied = { ok: false, reason: 'RENTAL_EDIT_NOT_ALLOWED' } as const;
        const status = rental.status_code;
        const beforePickup = status === 'pending' || status === 'confirmed';

        if (!beforePickup && (managerRestrictions || !['active', 'completed'].includes(status))) {
            return denied;
        }

        // Во время аренды разрешена только замена авто, после завершения — только даты.
        if (status === 'active' && (data.start_date !== undefined || data.end_date !== undefined)) {
            return denied;
        }
        if (status === 'completed' && (data.car_id !== undefined || await hasReview(client, rentalId))) {
            return denied;
        }

        const carId = data.car_id ?? rental.car_id;
        const startDate = data.start_date ?? rental.start_date;
        const endDate = data.end_date ?? rental.end_date;

        if (startDate > endDate) {
            return { ok: false, reason: 'INVALID_DATES' } as const;
        }

        // Обе даты должны сдвинуться на одинаковое число дней.
        if (Date.parse(startDate) - Date.parse(rental.start_date) !==
            Date.parse(endDate) - Date.parse(rental.end_date)) {
            return { ok: false, reason: 'DURATION_CHANGE_NOT_ALLOWED' } as const;
        }

        const today = todayInMoscow();
        if (status === 'completed' && endDate > today) return denied;
        if (managerRestrictions && (rental.end_date < today || endDate < today)) {
            return denied;
        }

        const paid = await getSucceededPaymentAmount(rentalId, client);
        if (paid === null || paid !== rental.total_price) {
            return { ok: false, reason: 'PAYMENT_MISMATCH' } as const;
        }

        if (carId !== rental.car_id || startDate !== rental.start_date) {
            // Сериализуем и исправления истории одной машины, даже если она уже выведена из парка.
            const cars = await getCarsForRentalEdit(rental.car_id, carId, client);
            if (status === 'completed') {
                if (await hasCompletedOverlap(client, carId, rentalId, startDate, endDate)) {
                    return { ok: false, reason: 'DATES_UNAVAILABLE' } as const;
                }
            } else {
                const car = cars.find(row => row.car_id === carId);
                if (!car || car.deleted_at !== null) {
                    return { ok: false, reason: 'CAR_NOT_FOUND' } as const;
                }
                if (car.status !== 'available') {
                    return { ok: false, reason: 'CAR_UNAVAILABLE' } as const;
                }

                const original = cars.find(row => row.car_id === rental.car_id);
                if (managerRestrictions && original?.price_per_day !== car.price_per_day) {
                    return { ok: false, reason: 'CAR_RATE_MISMATCH' } as const;
                }
            }

            const hasConflict = await findConflictingRentalsRepository(
                carId, startDate, endDate, client, rentalId
            );
            if (hasConflict) {
                return { ok: false, reason: 'DATES_UNAVAILABLE' } as const;
            }
        }

        const updatedRental = managerRestrictions
            ? await updateRentalManagerRepository(
                rentalId,
                data,
                client
            )
            : await updateRentalRepository(
                rentalId,
                data,
                client
            );

        if (!updatedRental) {
            return {
                ok: false,
                reason: 'RENTAL_EDIT_NOT_ALLOWED'
            } as const;
        }

        const carDiff = diff(rental, updatedRental, ['car_id']);
        const dateDiff = diff(rental, updatedRental, ['start_date', 'end_date']);
        if (carDiff) record({ action: 'rental.car_changed', entity_id: rentalId, ...carDiff });
        if (dateDiff) record({ action: 'rental.dates_changed', entity_id: rentalId, ...dateDiff });

        return {
            ok: true,
            rental: updatedRental
        } as const;
    });
}