import pool from '../db/database.js';
import type { PoolClient } from 'pg';
import type { NewPayment, PaymentResponse, PaymentStatusData } from '../schemas/payment.schema.js';


export async function getSucceededPaymentAmount(rentalId: number, client: PoolClient) {
    const result = await client.query<{ amount: number }>(`
        SELECT amount FROM payments
        WHERE rental_id = $1 AND status = 'succeeded'
    `, [rentalId]);

    return result.rows[0]?.amount ?? null;
}

export async function createPayment(
    client: PoolClient,
    data: NewPayment & { return_url: string }
) {
    const createPaymentQuery = `
            INSERT INTO payments (
                rental_id,
                amount,
                status, return_url
            )
            VALUES (
                $1, $2, $3, $4
            )
            RETURNING *
        `

    const createPaymentResult = await client.query<PaymentAttempt>(
        createPaymentQuery, [
        data.rental_id,
        data.amount,
        data.status,
        data.return_url,
    ]
    )

    if (createPaymentResult.rowCount === 0) {
        return null;
    }

    const chаngeRentalStatus = `
            UPDATE rentals
            SET status_id = (
                SELECT status_id
                FROM rental_statuses
                WHERE code = 'payment_in_progress'
            )
            WHERE rental_id = $1
        `

    await client.query(chаngeRentalStatus, [data.rental_id]);

    return createPaymentResult.rows[0];
}


export async function updatePaymentById(data: PaymentResponse, client: PoolClient) {
    let query = `
        UPDATE payments
        SET
            status = $2,
            external_payment_id = $3,
            confirmation_url = $4,
            updated_at = NOW()
        WHERE payment_id = $1
            AND status = 'creating'
        RETURNING *
    `

    const values = [data.payment_id, data.status, data.external_payment_id, data.confirmation_url]

    const result = await client.query(query, values);

    return result.rows[0];
}

export async function getPaymentForUpdate(
    client: PoolClient,
    payment_id: number
) {
    const query = `
        SELECT *
        FROM payments
        WHERE payment_id = $1
        FOR UPDATE
    `;

    const result = await client.query(query, [payment_id]);

    return result.rows[0] ?? null;
}

export async function updatePaymentStatus(
    client: PoolClient,
    data: PaymentStatusData
) {
    const query = `
        UPDATE payments
        SET
            status = $2,
            external_payment_id = $3,
            confirmation_url = NULL,
            updated_at = NOW(),
            paid_at = CASE
                WHEN $2::varchar = 'succeeded' THEN NOW()
                ELSE NULL
            END
        WHERE payment_id = $1
            AND status IN ('creating', 'pending')
        RETURNING *
    `;

    const values = [
        data.payment_id,
        data.status,
        data.external_payment_id
    ];

    const result = await client.query(query, values);

    return result.rows[0] ?? null;
}

export async function getPaymentById(
    payment_id: number,
    user_id: number
) {
    const query = `
        SELECT
            p.payment_id,
            p.rental_id,
            p.amount,
            p.currency,
            p.status,
            CASE WHEN p.status = 'pending' THEN p.confirmation_url END AS confirmation_url,
            p.created_at,
            p.updated_at,
            p.paid_at
        FROM payments AS p
        JOIN rentals AS r ON p.rental_id = r.rental_id
        WHERE p.payment_id = $1
            AND r.user_id = $2
    `;

    const result = await pool.query(query, [
        payment_id,
        user_id
    ]);

    return result.rows[0] ?? null;
}

export type PaymentAttempt = {
    payment_id: number;
    rental_id: number;
    amount: number;
    currency: string;
    idempotency_key: string;
    external_payment_id: string | null;
    status: 'creating' | 'pending' | 'succeeded' | 'canceled';
    confirmation_url: string | null;
    created_at: Date;
    return_url: string | null;
};

export async function getActivePayment(client: PoolClient, rentalId: number) {
    const result = await client.query<PaymentAttempt>(`
        SELECT * FROM payments
        WHERE rental_id = $1 AND status IN ('creating', 'pending')
    `, [rentalId]);
    return result.rows[0];
}

export async function readAttempt(id: number) {
    const result = await pool.query<PaymentAttempt>('SELECT * FROM payments WHERE payment_id = $1', [id]);
    return result.rows[0];
}

// Короткая блокировка для распределения работы. Сеть не держит транзакцию.
// Просроченный creating выбираем один раз для предупреждения, без нового списания.
export async function claimStalePayments() {
    const result = await pool.query<PaymentAttempt>(`
        UPDATE payments SET last_checked_at = NOW()
        WHERE payment_id IN (
            SELECT p.payment_id FROM payments p
            JOIN rentals r USING (rental_id)
            JOIN rental_statuses rs ON rs.status_id = r.status_id
            WHERE rs.code = 'payment_in_progress'
              AND p.status IN ('creating', 'pending')
              AND GREATEST(p.updated_at, p.last_checked_at) < NOW() - INTERVAL '2 minutes'
              AND (p.status = 'pending' OR p.last_checked_at IS NULL
                   OR (p.return_url IS NOT NULL AND p.last_checked_at < p.created_at + INTERVAL '23 hours'))
            ORDER BY GREATEST(p.updated_at, p.last_checked_at), p.payment_id
            LIMIT 10 FOR UPDATE OF p SKIP LOCKED
        ) RETURNING *
    `);
    return result.rows;
}
