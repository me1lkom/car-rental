import type { PoolClient } from 'pg';

export type Photo = {
    id: number;
    car_id: number;
    object_key: string;
    sort_order: number;
    is_primary: boolean;
    created_at: Date | string;
};

export const coverSql = `(SELECT p.object_key FROM car_photos p
    WHERE p.car_id = c.car_id AND p.is_primary) AS cover_key`;

export const gallerySql = `COALESCE((SELECT json_agg(p ORDER BY p.sort_order)
    FROM car_photos p WHERE p.car_id = c.car_id), '[]'::json) AS photos`;

export async function list(client: PoolClient, carId: number) {
    const result = await client.query<Photo>(
        'SELECT * FROM car_photos WHERE car_id=$1 ORDER BY sort_order', [carId]);
    return result.rows;
}

// Записи меняются только после блокировки соответствующей строки cars.
export async function append(client: PoolClient, carId: number, keys: string[], offset: number) {
    await client.query(`INSERT INTO car_photos (car_id, object_key, sort_order, is_primary)
        SELECT $1, key, $3::int + n - 1, $3::int = 0 AND n = 1
        FROM unnest($2::text[]) WITH ORDINALITY AS files(key, n)`, [carId, keys, offset]);
}

export async function reorder(client: PoolClient, carId: number, ids: number[]) {
    await client.query(`UPDATE car_photos p SET sort_order = pos.n - 1
        FROM unnest($2::int[]) WITH ORDINALITY AS pos(id, n)
        WHERE p.car_id=$1 AND p.id=pos.id`, [carId, ids]);
}

export async function primary(client: PoolClient, carId: number, id: number) {
    await client.query('UPDATE car_photos SET is_primary=false WHERE car_id=$1 AND is_primary', [carId]);
    await client.query('UPDATE car_photos SET is_primary=true WHERE car_id=$1 AND id=$2', [carId, id]);
}

export async function replace(client: PoolClient, carId: number, id: number, key: string) {
    await client.query('UPDATE car_photos SET object_key=$3 WHERE car_id=$1 AND id=$2', [carId, id, key]);
}

export async function remove(client: PoolClient, carId: number, id: number) {
    await client.query('DELETE FROM car_photos WHERE car_id=$1 AND id=$2', [carId, id]);
}
