import { coverSql, gallerySql } from './car-photos.repository.js';
import type { PoolClient } from 'pg';
import pool from '../db/database.js';
import type { NewCar, UpdateCar, CarsFilter } from '../schemas/cars.schema.js';


const publishedRatings = `
    LEFT JOIN (
        SELECT r.car_id, round(avg(v.rating), 1)::float8 AS average_rating, count(*)::int AS reviews_count
        FROM reviews v JOIN rentals r USING (rental_id)
        WHERE v.status = 'published'
        GROUP BY r.car_id
    ) ratings ON ratings.car_id = c.car_id
`;

export async function findCars(filters: CarsFilter) {
    const conditions: string[] = [];
    const values: (string | number)[] = [];

    function addFilter(column: string, value?: string | number) {
        if (value === undefined) return;

        values.push(value);
        conditions.push(`${column} = $${values.length}`);
    }

    addFilter('c.car_id', filters.car_id);

    addFilter('c.brand', filters.brand);
    addFilter('c.model', filters.model);
    addFilter('c.year', filters.year);
    addFilter('c.status', filters.status);

    addFilter('c.body_type_id', filters.body_type_id);
    addFilter('c.drive_type_id', filters.drive_type_id);
    addFilter('c.rental_class_id', filters.rental_class_id);
    addFilter('c.transmission_id', filters.transmission_id);
    addFilter('c.fuel_type_id', filters.fuel_type_id);
    addFilter('c.seats', filters.seats);
    addFilter('c.doors', filters.doors);

    if (filters.deleted !== undefined) {
        conditions.push(
            filters.deleted
                ? 'c.deleted_at IS NOT NULL'
                : 'c.deleted_at IS NULL'
        );
    }

    if (filters.search !== undefined) {
        values.push(`%${filters.search}%`);

        const param = `$${values.length}`;

        conditions.push(`(
        CONCAT_WS(' ', c.brand, c.model) ILIKE ${param}
        OR c.license_plate ILIKE ${param}
        OR c.year::text ILIKE ${param}
        OR c.car_id::text ILIKE ${param}
    )`);
    }

    if (
        filters.date_from !== undefined &&
        filters.date_to !== undefined
    ) {
        values.push(filters.date_from);
        const dateFromParam = `$${values.length}`;

        values.push(filters.date_to);
        const dateToParam = `$${values.length}`;

        conditions.push(`
            NOT EXISTS(
                SELECT 1
                FROM rentals AS r
                JOIN rental_statuses AS rs
                    ON r.status_id = rs.status_id
                WHERE r.car_id = c.car_id
                    AND r.start_date - 1 <= ${dateToParam}::date
                    AND r.end_date + 1 >= ${dateFromParam}::date
                    AND (
                        rs.code IN ('payment_in_progress', 'pending', 'confirmed', 'active')
                        OR (
                            rs.code = 'pending_payment'
                            AND r.hold_expires_at > NOW()
                        )
                    )
            )
        `);

        conditions.push(`c.status = 'available'`);
    }

    const whereClause = conditions.length > 0
        ? `WHERE ${conditions.join(' AND ')}`
        : '';

    const countQuery = `
        SELECT COUNT(*)::int AS total
        FROM cars AS c
        ${whereClause}
    `;

    const countResult = await pool.query(countQuery, values);

    const limitParam = values.length + 1;
    const offsetParam = values.length + 2;

    values.push(filters.limit, filters.offset);

    const query = `
        SELECT
            c.*, ${coverSql}, ratings.average_rating, COALESCE(ratings.reviews_count, 0) AS reviews_count,
            bt.name AS body_type_name,
            dt.name AS drive_type_name,
            rc.name AS rental_class_name,
            t.name AS transmission_name,
            ft.name AS fuel_type_name
        FROM cars AS c
        ${publishedRatings}
        LEFT JOIN body_types AS bt
            ON c.body_type_id = bt.body_type_id
        LEFT JOIN drive_types AS dt
            ON c.drive_type_id = dt.drive_type_id
        LEFT JOIN rental_classes AS rc
            ON c.rental_class_id = rc.rental_class_id
        LEFT JOIN transmissions AS t
            ON c.transmission_id = t.transmission_id
        LEFT JOIN fuel_types AS ft
            ON c.fuel_type_id = ft.fuel_type_id
        ${whereClause}
        ORDER BY c.car_id
        LIMIT $${limitParam}
        OFFSET $${offsetParam}
    `;

    const result = await pool.query(query, values);

    return {
        items: result.rows,
        total: countResult.rows[0].total
    };
}


export async function createCar(car: NewCar, client: PoolClient) {
    const result = await client.query(
        `INSERT INTO cars (
            license_plate,
            brand,
            model,
            year,
            image_url,
            description,
            price_per_day,
            status,
            body_type_id,
            drive_type_id,
            rental_class_id,
            transmission_id,
            fuel_type_id,
            seats,
            doors
        )
        VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9, $10,
            $11, $12, $13, $14, $15
        )
        RETURNING *`,
        [
            car.license_plate,
            car.brand,
            car.model,
            car.year,
            car.image_url,
            car.description,
            car.price_per_day,
            car.status,
            car.body_type_id,
            car.drive_type_id,
            car.rental_class_id,
            car.transmission_id,
            car.fuel_type_id,
            car.seats,
            car.doors
        ]
    );

    return result.rows[0];
}

export async function findCarsById(id: number, includeDeleted = false) {
    const query = `
        SELECT 
            c.*, ${gallerySql}, ratings.average_rating, COALESCE(ratings.reviews_count, 0) AS reviews_count,
            bt.name AS body_type_name,
            dt.name AS drive_type_name,
            rc.name AS rental_class_name,
            t.name AS transmission_name,
            ft.name AS fuel_type_name
        FROM cars AS c
        ${publishedRatings}
        LEFT JOIN body_types AS bt
            ON c.body_type_id = bt.body_type_id
        LEFT JOIN drive_types AS dt
            ON c.drive_type_id = dt.drive_type_id
        LEFT JOIN rental_classes AS rc
            ON c.rental_class_id = rc.rental_class_id
        LEFT JOIN transmissions AS t
            ON c.transmission_id = t.transmission_id
        LEFT JOIN fuel_types AS ft
            ON c.fuel_type_id = ft.fuel_type_id
        WHERE c.car_id = $1
            ${includeDeleted ? '' : 'AND c.deleted_at IS NULL'}
    `

    const result = await pool.query(query, [id]);
    return result.rows[0];
}


export async function updateCar(id: number, updates: UpdateCar, client: PoolClient) {
    const fields: string[] = []
    const values: unknown[] = []

    for (const [key, value] of Object.entries(updates)) {
        fields.push(`${key} = $${values.length + 1}`);
        values.push(value);
    }

    values.push(id);

    const query = `
        UPDATE cars 
        SET ${fields.join(', ')}
        WHERE car_id = $${values.length} AND deleted_at IS NULL
        RETURNING *
    `;

    const result = await client.query(query, values);

    return result.rows[0];
}

export async function temporaryFindAllCars() {
    const query = `
        SELECT c.*, ${coverSql} FROM cars c
    `
    const result = await pool.query(query);
    return result.rows;
}

export async function deleteCar(id: number, client: PoolClient) {
    const query = `
        UPDATE cars
        SET deleted_at = CURRENT_TIMESTAMP
        WHERE car_id = $1 AND deleted_at IS NULL
        RETURNING *
    `

    const result = await client.query(query, [id])

    return result.rows[0];
}

export async function restoreCar(id: number, client: PoolClient) {
    const query = `
        UPDATE cars 
        SET deleted_at = NULL
        WHERE car_id = $1
        RETURNING *
    `
    const result = await client.query(query, [id])

    return result.rows[0];
}

export async function getCarAttributes() {
    const [
        bodyTypes,
        driveTypes,
        rentalClasses,
        transmissions,
        fuelTypes
    ] = await Promise.all([
        pool.query('SELECT * FROM body_types ORDER BY name'),
        pool.query('SELECT * FROM drive_types ORDER BY name'),
        pool.query('SELECT * FROM rental_classes ORDER BY name'),
        pool.query('SELECT * FROM transmissions ORDER BY name'),
        pool.query('SELECT * FROM fuel_types ORDER BY name')
    ]);

    return {
        body_types: bodyTypes.rows,
        drive_types: driveTypes.rows,
        rental_classes: rentalClasses.rows,
        transmissions: transmissions.rows,
        fuel_types: fuelTypes.rows
    };
}

export async function findCarUnavailablePeriods(carId: number) {
    const query = `
        SELECT 
            (r.start_date - 1)::text AS start_date,
            (r.end_date + 1)::text AS end_date
        FROM rentals AS r
        JOIN rental_statuses AS rs 
            ON r.status_id = rs.status_id
        WHERE r.car_id = $1 AND (rs.code IN ('payment_in_progress', 'pending', 'confirmed', 'active') OR (
            rs.code = 'pending_payment' AND r.hold_expires_at > NOW()
        ))
        ORDER BY r.start_date;
    `

    const result = await pool.query(query, [carId])

    return result.rows;
}

export async function lockFavoriteOwner(userId: number, client: PoolClient) {
    await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR NO KEY UPDATE', [userId]);
}

export async function addFavoriteCar(userId: number, carId: number, client: PoolClient) {
    await client.query('INSERT INTO favorite (user_id, car_id) VALUES ($1, $2)', [userId, carId]);
}

export async function deleteFavoriteCar(userId: number, carId: number, client: PoolClient) {
    const result = await client.query(
        'DELETE FROM favorite WHERE user_id = $1 AND car_id = $2', [userId, carId]
    );
    return result.rowCount;
}

export async function clearCarFavorites(carId: number, client: PoolClient) {
    await client.query('DELETE FROM favorite WHERE car_id = $1', [carId]);
}

export async function countFavorites(userId: number, client: PoolClient) {
    const { rows } = await client.query(`
        SELECT count(*)::int AS total FROM favorite f
        JOIN cars c USING (car_id)
        WHERE f.user_id = $1 AND c.deleted_at IS NULL
    `, [userId]);
    return rows[0].total;
}

export async function lockCar(id: number, client: PoolClient) {
    const result = await client.query(
        'SELECT * FROM cars WHERE car_id = $1 FOR UPDATE', [id]
    );
    return result.rows[0];
}
