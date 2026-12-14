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
    data: NewPayment
) {
    const createPaymentQuery = `
            INSERT INTO payments (
                rental_id,
                amount,
                status
            )
            VALUES (
                $1, $2, $3
            )
            RETURNING *
        `

    const createPaymentResult = await client.query(
        createPaymentQuery, [
        data.rental_id,
        data.amount,
        data.status,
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
            p.confirmation_url,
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

export async function getPendingPaymentByRentalId(
    client: PoolClient,
    rental_id: number
) {
    const query = `
        SELECT
            payment_id,
            external_payment_id,
            status,
            confirmation_url
        FROM payments
        WHERE rental_id = $1
            AND status = 'pending'
            AND confirmation_url IS NOT NULL
            AND external_payment_id IS NOT NULL
    `;

    const result = await client.query(query, [rental_id]);

    return result.rows[0] ?? null;
}