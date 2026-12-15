import type { PoolClient } from 'pg';
import pool from '../db/database.js';
import type { UpdateUser, NewUserRecord, UsersFilter } from '../schemas/users.schema.js';

export async function getUsers(filters: UsersFilter) {
    const conditions: string[] = [];
    const values: (string | number)[] = [];

    function addFilter(column: string, value?: string | number) {
        if (value === undefined) return;

        values.push(value);
        conditions.push(`${column} = $${values.length}`);
    }

    addFilter('u.user_id', filters.user_id);
    addFilter('r.name', filters.role);

    if (filters.blocked !== undefined) {
        conditions.push(
            filters.blocked
                ? 'u.blocked_at IS NOT NULL'
                : 'u.blocked_at IS NULL'
        );
    }

    if (filters.search !== undefined) {
        values.push(`%${filters.search}%`);

        const param = `$${values.length}`;

        conditions.push(`(
            CONCAT_WS(' ', u.name, u.surname) ILIKE ${param}
            OR CONCAT_WS(' ', u.surname, u.name) ILIKE ${param}
            OR u.email ILIKE ${param}
            OR u.phone ILIKE ${param}
            OR u.user_id::text ILIKE ${param}
        )`);
    }

    const whereClause = conditions.length > 0
        ? `WHERE ${conditions.join(' AND ')}`
        : '';

    const limitParam = values.length + 1;
    const offsetParam = values.length + 2;

    const paginationValues = [
        ...values,
        filters.limit,
        filters.offset
    ];

    const usersResult = await pool.query(`
        SELECT
            u.user_id,
            u.name,
            u.surname,
            u.email,
            u.phone,
            r.name AS role,
            u.created_at,
            u.blocked_at
        FROM users u
        JOIN roles r ON u.role_id = r.role_id
        ${whereClause}
        ORDER BY u.user_id DESC
        LIMIT $${limitParam} OFFSET $${offsetParam}
    `, paginationValues);

    const countResult = await pool.query(`
        SELECT COUNT(*) AS total
        FROM users u
        JOIN roles r ON u.role_id = r.role_id
        ${whereClause}
    `, values);

    return {
        users: usersResult.rows,
        total: Number(countResult.rows[0].total)
    };
}

export async function createUser(user: NewUserRecord, client: PoolClient) {
    const query = `
        INSERT INTO users (
            name,
            surname, 
            email,
            phone,
            password_hash
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING 
            user_id,
            name,
            surname,
            email,
            phone,
            created_at
    `

    const values = [
        user.name,
        user.surname,
        user.email,
        user.phone,
        user.password_hash
    ]

    const result = await client.query(query, values);

    return result.rows[0]
}

export async function getUserById(id: number) {
    const query = `
        SELECT 
            u.user_id,
            u.name,
            u.surname,
            u.email,
            u.phone,
            r.name AS role, 
            u.created_at,
            u.blocked_at,
            COALESCE(json_agg(
                json_build_object(
                    'car_id', c.car_id,
                    'license_plate', c.license_plate,
                    'brand', c.brand,
                    'model', c.model,
                    'year', c.year
                )
            ) FILTER (WHERE c.car_id IS NOT NULL), '[]'::json) AS favorite_cars
        FROM users u
        JOIN roles r ON u.role_id = r.role_id
        LEFT JOIN favorite f ON f.user_id = u.user_id
        LEFT JOIN cars c ON c.car_id = f.car_id AND c.deleted_at IS NULL
        WHERE u.user_id = $1
        GROUP BY u.user_id, r.name;
    `

    const result = await pool.query(query, [id]);

    return result.rows[0];
}

export async function updateUser(id: number, updates: UpdateUser, client: PoolClient) {
    const fields: string[] = [];
    const values: unknown[] = [];

    for (const [key, value] of Object.entries(updates)) {
        fields.push(`${key} = $${values.length + 1}`);
        values.push(value);
    }

    values.push(id);

    const query = `
        UPDATE users 
        SET ${fields.join(', ')}
        WHERE user_id = $${values.length} AND blocked_at IS NULL
        RETURNING 
            user_id,
            name,
            surname,
            email,
            phone
    `;

    const result = await client.query(query, values);

    return result.rows[0];
}

// Одинаковый порядок при двух одновременных блокировках. После ожидания
// PostgreSQL повторно проверит blocked_at у изменившихся строк.
export async function isLastAdmin(id: number, client: PoolClient) {
    const { rows } = await client.query<{ user_id: number }>(`
        SELECT u.user_id FROM users u JOIN roles r USING (role_id)
        WHERE r.name = 'admin' AND u.blocked_at IS NULL
          AND EXISTS (SELECT 1 FROM users target WHERE target.user_id = $1 AND target.role_id = r.role_id)
        ORDER BY u.user_id
        FOR NO KEY UPDATE OF u
    `, [id]);
    return rows.length === 1 && rows[0]?.user_id === id;
}

export async function blockUser(
    id: number,
    client: PoolClient
) {
    const query = `
        UPDATE users u
        SET blocked_at = CURRENT_TIMESTAMP
        FROM roles r
        WHERE u.user_id = $1
          AND u.role_id = r.role_id
          AND u.blocked_at IS NULL
        RETURNING
            u.user_id,
            u.name,
            u.surname,
            u.email,
            u.phone,
            r.name AS role,
            u.created_at,
            u.blocked_at
    `;

    const result = await client.query(query, [id])

    return result.rows[0];
}


export async function unblockUser(id: number, client: PoolClient) {

    const query = `
        UPDATE users u
        SET blocked_at = NULL
        FROM roles r
        WHERE u.user_id = $1
            AND u.role_id = r.role_id
            AND u.blocked_at IS NOT NULL
        RETURNING
            u.user_id,
            u.name,
            u.surname,
            u.email,
            u.phone,
            r.name AS role,
            u.created_at,
            u.blocked_at
    `
    const result = await client.query(query, [id])

    return result.rows[0];
}

export async function changeUserPassword(id: number, passwordHash: string, client: PoolClient) {

    const updatePasswordQuery = `
        UPDATE users
        SET password_hash = $2
        WHERE user_id = $1 AND blocked_at IS NULL
        RETURNING user_id
    `;

    const updatePasswordResult = await client.query(updatePasswordQuery, [id, passwordHash]);

    if (updatePasswordResult.rowCount === 0) {
        return null;
    }

    const revokeSessionQuery = `
        UPDATE refresh_sessions
        SET revoked_at = NOW()
        WHERE user_id = $1 AND expire_at > NOW()
            AND revoked_at IS NULL
    `;

    await client.query(revokeSessionQuery, [id]);

    return updatePasswordResult.rows[0];
}

export async function returnPassword(id: number) {
    const query = `
        SELECT 
            user_id,
            password_hash
        FROM users
        WHERE user_id = $1 AND blocked_at IS NULL
    `;

    const result = await pool.query(query, [id]);

    return result.rows[0];
}

export async function deleteSession(
    userId: number,
    client: PoolClient
) {
    const query = `
        DELETE FROM refresh_sessions
        WHERE user_id = $1
    `

    await client.query(query, [userId])
}

export async function lockUser(id: number, client: PoolClient) {
    const result = await client.query(
        'SELECT name, surname, email, phone FROM users WHERE user_id = $1 FOR UPDATE', [id]
    );
    return result.rows[0];
}
