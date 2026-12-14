import type { PoolClient } from "pg";
import pool from './database.js';


export async function withTransaction<T>(
    operation: (client: PoolClient) => Promise<T>,
    onFailure?: (error: unknown, rolledBack: boolean) => void
): Promise<T> {
    const client = await pool.connect();

    let discard = false;
    try {
        await client.query('BEGIN');

        const result = await operation(client);

        await client.query('COMMIT');

        return result;
    } catch (error) {
        try {
            await client.query('ROLLBACK');
        } catch {
            discard = true;
        }
        onFailure?.(error, !discard);
        throw error;
    } finally {
        client.release(discard);
    }
}