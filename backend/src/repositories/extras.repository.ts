import type { PoolClient } from 'pg';
import pool from '../db/database.js';
import type {
    NewExstraRecord,
    updateExstraRecord
} from '../schemas/extra.schema.js';

export async function getExtras() {
    const query = `
        SELECT 
            extra_id,
            code,
            name,
            price,
            pricing_type
        FROM extras
    `

    const result = await pool.query(query);

    return result.rows;
}


export async function addExtra(data: NewExstraRecord, client: PoolClient) {
    const query = `
        INSERT INTO extras (code, name, price, pricing_type)
        VALUES ($1, $2, $3, $4)
        RETURNING *
    `

    const result = await client.query(query, [
        data.code,
        data.name,
        data.price,
        data.pricing_type
    ]);

    return result.rows[0];
}


export async function getExtrasById(id: number) {
    const query = `
        SELECT 
            extra_id,
            code,
            name,
            price,
            pricing_type
        FROM extras
        WHERE extra_id = $1
    `

    const result = await pool.query(query, [id]);

    return result.rows[0];
}

export async function updateExtras(id: number, data: updateExstraRecord, client: PoolClient) {
    const fields: string[] = []
    const values: unknown[] = []

    for (const [key, value] of Object.entries(data)) {
        fields.push(`${key} = $${values.length + 1}`);
        values.push(value);
    }

    values.push(id);


    const query = `
        UPDATE extras 
        SET ${fields.join(', ')}
        WHERE extra_id = $${values.length}
        RETURNING *
    `;

    const result = await client.query(query, values);

    return result.rows[0];
}

export async function getExtrasByIds(
    extra_ids: number[],
    client: PoolClient
) {
    const query = `
        SELECT
            extra_id,
            code,
            name,
            price,
            pricing_type
        FROM extras
        WHERE extra_id = ANY($1::integer[])
        ORDER BY extra_id
        FOR SHARE
    `;

    const result = await client.query<NewExstraRecord & { extra_id: number }>(query, [extra_ids]);

    return result.rows;
}

export async function lockExtra(id: number, client: PoolClient) {
    const result = await client.query(
        'SELECT * FROM extras WHERE extra_id = $1 FOR UPDATE', [id]
    );
    return result.rows[0];
}
