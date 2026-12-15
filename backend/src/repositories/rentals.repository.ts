import type { PoolClient } from 'pg';
import pool from '../db/database.js';
import type { NewRentalRecord, UpdateRentalData, RentalsFilter } from '../schemas/rentals.schema.js';

const rentalExtrasFields = `
    r.delivery_address,
    r.delivery_time,
    r.return_address,
    r.return_time,
    ARRAY(
        SELECT json_build_object(
            'extra_id', e.extra_id,
            'code', e.code,
            'name', e.name,
            'price', e.price,
            'pricing_type', e.pricing_type
        )
        FROM rental_extras re
        JOIN extras e ON e.extra_id = re.extra_id
        WHERE re.rental_id = r.rental_id
        ORDER BY e.extra_id
    ) AS extras
`;

const reviewFields = `
    (rs.code = 'completed' AND v.review_id IS NULL) AS can_review,
    CASE WHEN v.review_id IS NOT NULL THEN json_build_object(
        'review_id', v.review_id, 'rating', v.rating, 'status', v.status,
        'version', v.version, 'can_edit', v.status = 'rejected'
    ) END AS review,
`;

export async function getRentals(filters: RentalsFilter, own = false) {
    const conditions: string[] = [];
    const values: (string | number | string[])[] = [];

    function addFilter(column: string, value?: string | number) {
        if (value === undefined) return;

        values.push(value);
        conditions.push(`${column} = $${values.length}`)
    }

    addFilter('r.rental_id', filters.rental_id);
    addFilter('r.car_id', filters.car_id);
    addFilter('r.user_id', filters.user_id);

    if (filters.status !== undefined) {
        values.push(filters.status);
        conditions.push(`rs.code = ANY($${values.length}::text[])`)
    }

    if (filters.date_from !== undefined) {
        values.push(filters.date_from);
        conditions.push(`r.end_date >= $${values.length}::date`)
    }

    if (filters.date_to !== undefined) {
        values.push(filters.date_to);
        conditions.push(`r.start_date <= $${values.length}::date`)
    }

    if (filters.search !== undefined) {
        values.push(`%${filters.search}%`);

        const param = `$${values.length}`;

        conditions.push(`(
            CONCAT_WS(' ', c.brand, c.model) ILIKE ${param}
            OR c.license_plate ILIKE ${param}
            OR CONCAT_WS(' ', u.name, u.surname) ILIKE ${param}
            OR CONCAT_WS(' ', u.surname, u.name) ILIKE ${param}
            OR u.email ILIKE ${param}
            OR u.phone ILIKE ${param}
            OR r.rental_id::text ILIKE ${param}
        )`);
    }

    const whereClause = conditions.length > 0
        ? `WHERE ${conditions.join(' AND ')}`
        : '';

    const limitParams = values.length + 1;
    const offsetParams = values.length + 2;

    const paginationValues = [
        ...values,
        filters.limit,
        filters.offset
    ];

    const client = await pool.connect();

    try {
        const rentalsResult = await client.query(`
            SELECT 
                r.rental_id,
                r.start_date,
                r.end_date,
                r.created_at,
                r.total_price,
                rs.name AS status_name,
                rs.code AS status_code,
                r.hold_expires_at,
                ${own ? reviewFields : ''}
                ${rentalExtrasFields},
                json_build_object(
                    'car_id', c.car_id,
                    'license_plate', c.license_plate,
                    'brand', c.brand,
                    'model', c.model,
                    'year', c.year
                ) as car,
                json_build_object(
                    'user_id', u.user_id,
                    'role_name', rl.name,
                    'name', u.name,
                    'surname', u.surname,
                    'email', u.email,
                    'phone', u.phone
                ) as user
            FROM rentals AS r
            ${own ? 'LEFT JOIN reviews v ON v.rental_id = r.rental_id' : ''}
            JOIN cars AS c ON r.car_id = c.car_id
            JOIN rental_statuses AS rs ON r.status_id = rs.status_id
            JOIN users AS u ON r.user_id = u.user_id
            JOIN roles AS rl ON u.role_id = rl.role_id
            ${whereClause}
            ORDER BY r.rental_id DESC
            LIMIT $${limitParams} OFFSET $${offsetParams}
        `, paginationValues);

        const countResult = await client.query(`
            SELECT
                COUNT(*) AS total
            FROM rentals AS r
            JOIN rental_statuses AS rs ON r.status_id = rs.status_id
            JOIN users AS u ON r.user_id = u.user_id
            JOIN cars AS c ON r.car_id = c.car_id
            ${whereClause}
        `, values);

        return {
            rentals: rentalsResult.rows,
            total: Number(countResult.rows[0].total)
        };
    } finally {
        client.release();
    }
}

export async function getRentalById(rental_id: number, user_id?: number) {

    let query = `
        SELECT 
            r.rental_id,
            r.start_date,
            r.end_date,
            r.created_at,
            r.total_price,
            rs.name AS status_name,
            rs.code AS status_code,
            r.hold_expires_at,
            ${reviewFields}
            ${rentalExtrasFields},
            json_build_object(
                'car_id', c.car_id,
                'license_plate', c.license_plate,
                'brand', c.brand,
                'model', c.model,
                'year', c.year
            ) as car,
            json_build_object(
                'user_id', u.user_id,
                'role_name', rl.name,
                'name', u.name,
                'surname', u.surname,
                'email', u.email,
                'phone', u.phone
            ) as user
        FROM rentals AS r
        LEFT JOIN reviews v ON v.rental_id = r.rental_id
        JOIN cars AS c ON r.car_id = c.car_id
        JOIN rental_statuses AS rs ON r.status_id = rs.status_id
        JOIN users AS u ON r.user_id = u.user_id
        JOIN roles AS rl ON u.role_id = rl.role_id
        WHERE r.rental_id = $1
    `

    const values = [rental_id]

    if (user_id !== undefined) {
        query += ` AND r.user_id = $2`;
        values.push(user_id)
    }

    const result = await pool.query(query, values);

    return result.rows[0];
}

export async function getUserRentalById(rental_id: number, user_id: number) {
    return getRentalById(rental_id, user_id);
}

export async function getUserRentalByIdForPayment(client: PoolClient, rental_id: number, user_id: number) {
    let query = `
        SELECT 
            r.rental_id,
            r.start_date,
            r.end_date,
            r.created_at,
            r.total_price,
            rs.name AS status_name,
            rs.code AS status_code,
            r.hold_expires_at
        FROM rentals AS r
        JOIN rental_statuses AS rs ON r.status_id = rs.status_id
        WHERE 
            r.rental_id = $1 AND r.user_id = $2 
            AND  r.hold_expires_at > clock_timestamp()
            AND rs.code = 'pending_payment'
        FOR UPDATE OF r
    `

    const values = [rental_id, user_id]

    const result = await client.query(query, values);

    return result.rows[0];
}

export async function updateRentalAfterPayment(
    client: PoolClient,
    rental_id: number,
    status: 'pending' | 'cancelled'
) {
    const query = `
        UPDATE rentals
        SET
            status_id = (
                SELECT status_id
                FROM rental_statuses
                WHERE code = $2
            ),
            hold_expires_at = NULL
        WHERE rental_id = $1
            AND status_id = (
                SELECT status_id
                FROM rental_statuses
                WHERE code = 'payment_in_progress'
            )
        RETURNING *
    `;

    const result = await client.query(query, [
        rental_id,
        status
    ]);

    return result.rows[0] ?? null;
}

// В истории проверяем только пересечение включительных дат, без буфера календаря продаж.
export async function hasCompletedOverlap(
    client: PoolClient, carId: number, rentalId: number, startDate: string, endDate: string
) {
    const result = await client.query(`
        SELECT 1 FROM rentals r JOIN rental_statuses rs USING (status_id)
        WHERE r.car_id = $1 AND r.rental_id <> $2 AND rs.code = 'completed'
          AND r.start_date <= $4::date AND r.end_date >= $3::date
        LIMIT 1
    `, [carId, rentalId, startDate, endDate]);
    return result.rowCount !== 0;
}

export async function findConflictingRentals(
    car_id: number,
    start_date: string,
    end_date: string,
    client?: PoolClient,
    excludeRentalId?: number
) {
    const db = client ?? pool;

    let excludeCondition = '';

    if (excludeRentalId !== undefined) {
        excludeCondition = `AND r.rental_id <> $4`;
    }

    const query = `
        SELECT EXISTS(
            SELECT 1
            FROM rentals AS r
            JOIN rental_statuses AS rs
                ON r.status_id = rs.status_id
            WHERE r.car_id = $1
                AND r.start_date - 1 <= $3::date
                AND r.end_date + 1 >= $2::date
                AND (
                    rs.code IN ('payment_in_progress', 'pending', 'confirmed', 'active')
                    OR (
                        rs.code = 'pending_payment'
                        AND r.hold_expires_at > NOW()
                    )
                )
                ${excludeCondition}
        ) AS has_conflict;
    `;

    const values: (number | string)[] = [
        car_id,
        start_date,
        end_date
    ];

    if (excludeRentalId !== undefined) {
        values.push(excludeRentalId);
    }

    const result = await db.query(query, values);

    return result.rows[0].has_conflict as boolean;
}

export async function getCarPricePerDay(car_id: number) {
    const query = `
        SELECT price_per_day
        FROM cars
        WHERE car_id = $1
    `;

    const result = await pool.query<{ price_per_day: number }>(
        query,
        [car_id]
    );

    return result.rows[0]?.price_per_day ?? null;
}

export async function getCarForUpdate(car_id: number, client: PoolClient) {
    const query = `
        SELECT
            car_id,
            price_per_day,
            status
        FROM cars
        WHERE car_id = $1
            AND deleted_at IS NULL
        FOR UPDATE
    `;

    const result = await client.query(query, [car_id]);

    return result.rows[0] ?? null;
}


export async function createRental(
    rental: NewRentalRecord,
    client: PoolClient
) {
    const query = `
        INSERT INTO rentals (
            user_id,
            car_id,
            start_date,
            end_date,
            total_price,
            delivery_address,
            delivery_time,
            return_address,
            return_time,
            status_id,
            hold_expires_at
        )
        VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, (
                SELECT status_id
                FROM rental_statuses
                WHERE code = 'pending_payment'
            ),
            NOW() + INTERVAL '15 minutes'
        )
        RETURNING *;
    `;

    const values = [
        rental.user_id,
        rental.car_id,
        rental.start_date,
        rental.end_date,
        rental.total_price,
        rental.delivery_address ?? null,
        rental.delivery_time ?? null,
        rental.return_address ?? null,
        rental.return_time ?? null
    ];

    const result = await client.query(query, values);

    return result.rows[0];
}

export async function addRentalExtras(
    rental_id: number,
    extra_ids: number[],
    client: PoolClient
) {
    const query = `
        INSERT INTO rental_extras (rental_id, extra_id)
        SELECT $1, unnest($2::integer[])
    `;

    await client.query(query, [rental_id, extra_ids]);
}

export async function findRentalCarId(
    rental_id: number,
    client: PoolClient
) {
    const result = await client.query<{ car_id: number }>(`
        SELECT car_id
        FROM rentals
        WHERE rental_id = $1
    `, [rental_id]);

    return result.rows[0]?.car_id ?? null;
}

export async function updateRentalStatus(
    rentalId: number,
    expectedStatuses: string[],
    newStatus: string,
    client: PoolClient
) {

    const placeholders = expectedStatuses.map((_, index) => `$${index + 3}`).join(', ');

    const query = `
        UPDATE rentals 
        SET status_id = (
            SELECT status_id
            FROM rental_statuses
            WHERE code = $1
        )
        WHERE rental_id = $2
            AND status_id IN (
                SELECT status_id
                FROM rental_statuses
                WHERE code IN (${placeholders})
            )
        RETURNING *
    `;

    const result = await client.query(query, [newStatus, rentalId, ...expectedStatuses])

    return result.rows[0];
}

export async function updateRental(
    rentalId: number,
    data: UpdateRentalData,
    client: PoolClient,
    managerRole?: boolean
) {
    const allowedFields = [
        'car_id',
        'start_date',
        'end_date'
    ] as const;

    const fields = allowedFields.filter(
        field => data[field] !== undefined
    );

    if (fields.length === 0) {
        throw new Error('No fields to update');
    }

    const setClause = fields
        .map((field, index) => `${field} = $${index + 2}`)
        .join(', ');

    const values = [
        rentalId,
        ...fields.map(field => data[field])
    ];

    let query = `
        UPDATE rentals
        SET ${setClause}
        WHERE rental_id = $1
    `;

    if (managerRole) {
        query += `
        AND status_id IN (
            SELECT status_id
            FROM rental_statuses
            WHERE code IN ('pending', 'confirmed')
        )
        AND end_date >= (NOW() AT TIME ZONE 'Europe/Moscow')::date
    `;
    }

    query += ` RETURNING *;`;

    const result = await client.query(query, values);

    return result.rows[0];
}

export async function updateRentalManager(
    rentalId: number,
    data: UpdateRentalData,
    client: PoolClient
) {
    return updateRental(rentalId, data, client, true);
}

export async function getRentalForUpdate(
    rentalId: number,
    client: PoolClient
) {
    // После ожидания блокировки статус мог измениться. Соединяем справочник
    // с уже заблокированной версией аренды, чтобы не потерять строку при JOIN.
    const query = `
        WITH locked AS (
            SELECT rental_id, user_id, car_id, start_date, end_date, total_price, status_id
            FROM rentals WHERE rental_id = $1 FOR UPDATE
        )
        SELECT r.rental_id, r.user_id, r.car_id, r.start_date::text, r.end_date::text,
               r.total_price, rs.code AS status_code
        FROM locked r JOIN rental_statuses rs ON rs.status_id = r.status_id
    `;

    const result = await client.query(query, [rentalId]);

    return result.rows[0];
}

export async function getCarsForRentalEdit(
    originalId: number,
    targetId: number,
    client: PoolClient
) {
    // Один порядок блокировок для встречных замен автомобилей.
    const result = await client.query<{
        car_id: number;
        price_per_day: number;
        status: string;
        deleted_at: Date | null;
    }>(`
        SELECT car_id, price_per_day, status, deleted_at
        FROM cars
        WHERE car_id IN ($1, $2)
        ORDER BY car_id
        FOR UPDATE
    `, [originalId, targetId]);

    return result.rows;
}
