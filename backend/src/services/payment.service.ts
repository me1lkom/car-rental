import {
    createPayment as createPaymentRepository,
    updatePaymentById as updatePaymentByIdRepository,
    getPaymentById as getPaymentByIdRepository
} from '../repositories/payment.repository.js';
import { getPaymentConfig } from '../config/payment.config.js';
import type { InputPaymentData } from '../types/serviceInput.js';
import { paymentResponseSchema } from '../schemas/payment.schema.js';
import { withTransaction } from '../db/transaction.js';
import { HttpError } from '../middleware/error-handler.js';
import {
    getPaymentForUpdate as getPaymentForUpdateRepository,
    updatePaymentStatus as updatePaymentStatusRepository,
    getPendingPaymentByRentalId as getPendingPaymentByRentalIdRepository
} from '../repositories/payment.repository.js';
import {
    getRentalForUpdate as getRentalForUpdateRepository,
    updateRentalAfterPayment as updateRentalAfterPaymentRepository,
    getUserRentalByIdForPayment as getUserRentalByIdForPaymentRepository,
    getCarForUpdate as getCarForUpdateRepository
} from '../repositories/rentals.repository.js';
import type { PaymentStatusData } from '../schemas/payment.schema.js';


export async function createPayment(paymentData: InputPaymentData) {

    const { rental_id, user_id } = paymentData;
    const { return_url, payment_service_url, token } = getPaymentConfig();

    const resultDB = await withTransaction(async (client) => {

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

            const existingPayment = await getPendingPaymentByRentalIdRepository(
                client,
                rental_id
            );

            if (!existingPayment) {
                throw new HttpError(409, 'Payment unavailable');
            }

            return existingPayment;
        }

        const rental = await getUserRentalByIdForPaymentRepository(
            client,
            rental_id,
            user_id
        );

        if (!rental) {
            return null;
        }

        const payment = await createPaymentRepository(client, {
            rental_id,
            amount: rental.total_price,
            status: 'creating'
        });

        if (!payment) {
            throw new HttpError(500, 'Failed to create payment');
        }

        return payment;
    });


    if (!resultDB) {
        return {
            ok: false,
            reason: 'RENTAL_ERROR'
        } as const;
    }


    if (resultDB.status === 'pending') {
        return {
            ok: true,
            reused: true,
            data: {
                payment_id: resultDB.payment_id,
                external_payment_id: resultDB.external_payment_id,
                status: resultDB.status,
                confirmation_url: resultDB.confirmation_url
            }
        } as const;
    }

    const payload = {
        payment_id: resultDB.payment_id,
        rental_id: resultDB.rental_id,
        amount: resultDB.amount,
        idempotency_key: resultDB.idempotency_key,
        return_url
    };

    const resultPS = await fetch(`${payment_service_url}/payments`, {
        method: 'POST',

        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
        },

        body: JSON.stringify(payload),

        signal: AbortSignal.timeout(50000)
    });


    if (!resultPS.ok) {
        return {
            ok: false,
            reason: 'PAYMENT_SERVICE_ERROR'
        } as const;
    }


    const data = await resultPS.json();

    const validation = paymentResponseSchema.safeParse(data);

    if (!validation.success) {
        return {
            ok: false,
            reason: 'INVALID_PAYMENT_RESPONSE'
        } as const;
    }

    const payment = validation.data;

    if (payment.payment_id !== resultDB.payment_id) {
        return {
            ok: false,
            reason: 'PAYMENT_ID_MISMATCH'
        } as const;
    }

    if (
        payment.status !== 'pending' ||
        !payment.confirmation_url
    ) {
        return {
            ok: false,
            reason: 'UNEXPECTED_PAYMENT_STATE'
        } as const;
    }

    const updatePaymentResult = await updatePaymentByIdRepository(payment);

    if (!updatePaymentResult) {
        return {
            ok: false,
            reason: 'PAYMENT_UPDATE_ERROR'
        } as const;
    }

    return {
        ok: true,
        reused: false,
        data: payment
    } as const;
}

export async function processPaymentStatus(data: PaymentStatusData) {
    return withTransaction(async (client) => {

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
    });
}

export async function getPaymentById(
    payment_id: number,
    user_id: number
) {
    return getPaymentByIdRepository(payment_id, user_id);
}