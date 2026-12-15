import { randomUUID } from 'node:crypto';
import {
    createPayment as createPaymentRepository,
    updatePaymentById as updatePaymentByIdRepository,
    getPaymentById as getPaymentByIdRepository
} from '../repositories/payment.repository.js';
import { getPaymentConfig } from '../config/payment.config.js';
import type { InputPaymentData } from '../types/serviceInput.js';
import { paymentResponseSchema } from '../schemas/payment.schema.js';
import type { AuditContext } from '../types/audit.js';
import { withAudit } from './audit.service.js';
import { HttpError } from '../middleware/error-handler.js';
import {
    getPaymentForUpdate as getPaymentForUpdateRepository,
    updatePaymentStatus as updatePaymentStatusRepository,
    getActivePayment, readAttempt, claimStalePayments, type PaymentAttempt
} from '../repositories/payment.repository.js';
import {
    getRentalForUpdate as getRentalForUpdateRepository,
    updateRentalAfterPayment as updateRentalAfterPaymentRepository,
    getUserRentalByIdForPayment as getUserRentalByIdForPaymentRepository,
    getCarForUpdate as getCarForUpdateRepository
} from '../repositories/rentals.repository.js';
import type { PaymentStatusData } from '../schemas/payment.schema.js';


export async function createPayment(paymentData: InputPaymentData, ctx: AuditContext) {

    const { rental_id, user_id } = paymentData;
    const { return_url } = getPaymentConfig();

    const resultDB = await withAudit(ctx, async (client, record) => {

        const currentRental = await getRentalForUpdateRepository(
            rental_id,
            client
        );

        if (!currentRental || currentRental.user_id !== user_id) {
            return null;
        }

        const currentCar = await getCarForUpdateRepository(
            currentRental.car_id,
            client
        )

        if (!currentCar) {
            return null;
        }

        if (currentRental.status_code === 'payment_in_progress') {

            const existingPayment = await getActivePayment(
                client,
                rental_id
            );

            if (!existingPayment) {
                throw new HttpError(409, 'Payment unavailable');
            }

            return { ...existingPayment, reused: true };
        }

        const rental = await getUserRentalByIdForPaymentRepository(
            client,
            rental_id,
            user_id
        );

        if (!rental) {
            return null;
        }

        // Уже запущенная оплата обрабатывается выше. Проверяем только новый платёж.
        if (currentCar.status !== 'available') {
            throw new HttpError(409, 'Car unavailable');
        }

        const payment = await createPaymentRepository(client, {
            rental_id,
            amount: rental.total_price,
            status: 'creating', return_url
        });

        if (!payment) {
            throw new HttpError(500, 'Failed to create payment');
        }

        record({ action: 'payment.created', entity_id: payment.payment_id,
            new_values: { status: 'creating', amount: payment.amount, currency: payment.currency },
            metadata: { rental_id } });
        record({ action: 'rental.payment_started', entity_id: rental_id,
            old_values: { status: 'pending_payment' }, new_values: { status: 'payment_in_progress' },
            metadata: { payment_id: payment.payment_id } });
        return { ...payment, reused: false };
    });


    if (!resultDB) {
        return {
            ok: false,
            reason: 'RENTAL_ERROR'
        } as const;
    }


    if (resultDB.status === 'pending') return paymentResult(resultDB, true);

    const payment = await synchronizePayment(resultDB, ctx);
    return paymentResult(payment, payment.status !== 'pending' || resultDB.reused);
}

function paymentResult(payment: PaymentAttempt, reused: boolean) {
    return {
        ok: true, reused,
        data: {
            payment_id: payment.payment_id,
            external_payment_id: payment.external_payment_id,
            status: payment.status,
            confirmation_url: payment.status === 'pending' ? payment.confirmation_url : null
        }
    } as const;
}

async function requestPayment(attempt: PaymentAttempt, ctx: AuditContext) {
    const { payment_service_url, token } = getPaymentConfig();
    const creating = attempt.status === 'creating';
    const url = payment_service_url + '/payments' + (creating ? '' : '/' + attempt.external_payment_id);
    const signal = AbortSignal.timeout(50000);
    try {
        const response = await fetch(url, {
            method: creating ? 'POST' : 'GET',
            headers: {
                Authorization: 'Bearer ' + token,
                'X-Request-Id': ctx.request_id,
                'Content-Type': 'application/json'
            },
            ...(creating ? { body: JSON.stringify({
                payment_id: attempt.payment_id, rental_id: attempt.rental_id,
                amount: attempt.amount, idempotency_key: attempt.idempotency_key, return_url: attempt.return_url
            }) } : {}),
            signal
        });
        if (response.status === 504) throw new HttpError(504, 'Payment service timeout');
        if (!response.ok) throw new HttpError(502, 'Payment service unavailable');
        const result = paymentResponseSchema.safeParse(await response.json());
        if (!result.success) throw new HttpError(502, 'Invalid payment response');
        const data = result.data;
        if (data.payment_id !== attempt.payment_id || data.rental_id !== attempt.rental_id ||
            data.amount !== attempt.amount.toFixed(2) || data.currency !== attempt.currency ||
            (attempt.external_payment_id && data.external_payment_id !== attempt.external_payment_id)) {
            throw new HttpError(502, 'Payment data mismatch');
        }
        return data;
    } catch (error) {
        if (error instanceof HttpError) throw error;
        if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
            throw new HttpError(504, 'Payment service timeout');
        }
        throw new HttpError(502, 'Invalid payment response');
    }
}

async function synchronizePayment(attempt: PaymentAttempt, ctx: AuditContext) {
    // ЮKassa хранит ключ 24 часа. Оставляем запас на доставку запроса.
    if (attempt.status === 'creating' && (!attempt.return_url || Date.now() - attempt.created_at.getTime() >= 23 * 3600000)) {
        ctx.log.error({ event: 'payment.manual_review', payment_id: attempt.payment_id });
        throw new HttpError(409, 'Payment requires manual review');
    }

    let data;
    try {
        data = await requestPayment(attempt, ctx);
    } catch (error) {
        ctx.log.error({ event: 'payment.service_error', payment_id: attempt.payment_id,
            status: error instanceof HttpError ? error.status : 500 });
        // Webhook мог успешно завершить платёж даже при потере HTTP-ответа.
        const current = await readAttempt(attempt.payment_id);
        if (current && current.status !== 'creating') return current;
        throw error;
    }

    if (data.status === 'succeeded' || data.status === 'canceled') {
        await processPaymentStatus({
            payment_id: data.payment_id, rental_id: data.rental_id,
            amount: data.amount, currency: data.currency,
            external_payment_id: data.external_payment_id, status: data.status
        }, ctx);
    } else if (data.status === 'pending' && attempt.status === 'creating' && data.confirmation_url) {
        await withAudit(ctx, async (client, record) => {
            const updated = await updatePaymentByIdRepository(data, client);
            if (updated) record({ action: 'payment.pending', entity_id: data.payment_id,
                old_values: { status: 'creating' }, new_values: { status: 'pending' },
                metadata: { rental_id: data.rental_id } });
        });
    }

    // Условный UPDATE мог уступить webhook или параллельному запуску.
    const current = await readAttempt(attempt.payment_id);
    if (!current || current.status === 'creating' || current.external_payment_id !== data.external_payment_id) {
        throw new HttpError(502, 'Unexpected payment state');
    }
    return current;
}

export async function reconcilePayments(log: AuditContext['log']) {
    const attempts = await claimStalePayments();
    await Promise.all(attempts.map(async attempt => {
        const request_id = randomUUID();
        const child = log.child({ request_id, payment_id: attempt.payment_id });
        try {
            await synchronizePayment(attempt, {
                actor_type: 'system', actor_id: null, actor_role: null, request_id, log: child
            });
        } catch {
            child.error({ event: 'payment.reconciliation_failed' });
        }
    }));
}

export async function processPaymentStatus(data: PaymentStatusData, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {

        const rental = await getRentalForUpdateRepository(
            data.rental_id,
            client
        );

        if (!rental) {
            throw new HttpError(404, 'Rental not found');
        }

        const payment = await getPaymentForUpdateRepository(
            client,
            data.payment_id
        );

        if (!payment) {
            throw new HttpError(404, 'Payment not found');
        }

        if (
            payment.rental_id !== data.rental_id ||
            `${payment.amount}.00` !== data.amount ||
            payment.currency !== data.currency
        ) {
            ctx.log.error({ event: 'payment.amount_mismatch', payment_id: data.payment_id });
            throw new HttpError(409, 'Payment data mismatch');
        }

        if (
            payment.external_payment_id &&
            payment.external_payment_id !== data.external_payment_id
        ) {
            throw new HttpError(409, 'External payment id mismatch');
        }

        if (payment.status === data.status) {
            return;
        }

        if (
            payment.status !== 'creating' &&
            payment.status !== 'pending'
        ) {
            throw new HttpError(409, 'Invalid payment status');
        }

        if (rental.status_code !== 'payment_in_progress') {
            throw new HttpError(409, 'Invalid rental status');
        }

        if (rental.total_price !== payment.amount) {
            ctx.log.error({ event: 'payment.amount_mismatch', payment_id: data.payment_id });
            throw new HttpError(409, 'Rental price mismatch');
        }

        const updatedPayment = await updatePaymentStatusRepository(
            client,
            data
        );

        if (!updatedPayment) {
            throw new HttpError(500, 'Failed to update payment');
        }

        const rentalStatus = data.status === 'succeeded'
            ? 'pending'
            : 'cancelled';

        const updatedRental = await updateRentalAfterPaymentRepository(
            client,
            data.rental_id,
            rentalStatus
        );

        if (!updatedRental) {
            throw new HttpError(500, 'Failed to update rental');
        }

        record({ action: data.status === 'succeeded' ? 'payment.succeeded' : 'payment.canceled',
            entity_id: payment.payment_id, old_values: { status: payment.status },
            new_values: { status: data.status },
            metadata: { rental_id: rental.rental_id, amount: payment.amount, currency: payment.currency } });
        record({ action: data.status === 'succeeded' ? 'rental.paid' : 'rental.cancelled',
            entity_id: rental.rental_id, old_values: { status: rental.status_code },
            new_values: { status: rentalStatus }, metadata: { payment_id: payment.payment_id } });
    });
}

export async function getPaymentById(
    payment_id: number,
    user_id: number
) {
    return getPaymentByIdRepository(payment_id, user_id);
}