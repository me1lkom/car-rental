import type { PoolClient } from "pg";
import pool from './database.js';


export async function withTransaction<T>(
    operation: (client: PoolClient) => Promise<T>,
    onFailure?: (error: unknown, rolledBack: boolean, committing: boolean) => void,
    beforeCommit?: () => void
): Promise<T> {
    const client = await pool.connect();

    let discard = false;
    let committing = false;
    try {
        await client.query('BEGIN');

        const result = await operation(client);

        beforeCommit?.();
        committing = true;
        await client.query('COMMIT');

        return result;
    } catch (error) {
        try {
            await client.query('ROLLBACK');
        } catch {
            discard = true;
        }
        // ROLLBACK после потери ответа COMMIT не подтверждает откат.
        onFailure?.(error, !discard && !committing, committing);
        throw error;
    } finally {
        client.release(discard);
    }
}