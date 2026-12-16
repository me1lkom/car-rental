import { randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';
import sharp from 'sharp';
import type { PoolClient } from 'pg';
import type { AuditContext, AuditEvent } from '../types/audit.js';
import { HttpError } from '../middleware/error-handler.js';
import * as storage from '../storage/s3.js';
import * as repo from '../repositories/car-photos.repository.js';
import { lockCar } from '../repositories/cars.repository.js';
import { gallery } from './car-images.js';
import { withAudit } from './audit.service.js';

const bucket = process.env.S3_BUCKET || 'car-rental-public';
sharp.cache(false);
sharp.concurrency(1);

async function convert(file: Express.Multer.File) {
    const handle = await open(file.path, 'r');
    const header = Buffer.alloc(12);
    try {
        await handle.read(header, 0, header.length, 0);
    } finally {
        await handle.close();
    }
    const format = header.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpeg'
        : header.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png'
        : header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : null;
    if (!format || file.mimetype !== 'image/' + format) throw new HttpError(415, 'Invalid photo type');
    try {
        const image = sharp(file.path, { limitInputPixels: 32000000, failOn: 'warning', sequentialRead: true });
        const metadata = await image.metadata();
        if (metadata.format !== format || (metadata.pages ?? 1) !== 1) throw new Error('Unsupported image');
        return await image.rotate().resize(1920, 1920, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 85 }).toBuffer();
    } catch {
        throw new HttpError(415, 'Invalid, animated or oversized image');
    }
}

async function cleanup(keys: string[], ctx: AuditContext, phase: string) {
    for (const key of keys) {
        try {
            await storage.deleteObject(bucket, key);
        } catch {
            ctx.log.error({ event: 'photo.cleanup_failed', request_id: ctx.request_id, key, phase });
        }
    }
}

type Write<T> = (client: PoolClient, record: (event: AuditEvent) => void,
    keys: string[], obsolete: string[]) => Promise<T>;

// Только новые UUID. До завершения PUT не занимаем подключение к PostgreSQL.
export async function withPhotos<T>(files: Express.Multer.File[], ctx: AuditContext, write: Write<T>) {
    const keys: string[] = [];
    const obsolete: string[] = [];
    let committing = false;
    try {
        for (const file of files) {
            const bytes = await convert(file);
            const key = 'cars/' + randomUUID() + '.webp';
            try {
                await storage.putObject(bucket, key, bytes, 'image/webp');
                keys.push(key);
            } catch (error: any) {
                // PUT мог пройти до таймаута. При конфликте ключ принадлежит другому объекту.
                const status = error.$metadata?.httpStatusCode;
                if (status !== 409 && status !== 412) keys.push(key);
                ctx.log.error({ event: 'photo.upload_failed', request_id: ctx.request_id, key, status });
                throw new HttpError(502, 'Photo storage unavailable');
            }
        }
        const result = await withAudit(ctx, (client, record) => write(client, record, keys, obsolete),
            () => { committing = true; });
        await cleanup(obsolete, ctx, 'after_commit');
        return result;
    } catch (error) {
        if (!committing) await cleanup(keys, ctx, 'compensation');
        else ctx.log.error({ event: 'photo.commit_unknown', request_id: ctx.request_id, keys, obsolete });
        throw error;
    }
}

type Change = { action: 'add' } | { action: 'order'; ids: number[] }
    | { action: 'replace' | 'remove' | 'primary'; id: number };

export async function changePhotos(carId: number, change: Change, ctx: AuditContext, files: Express.Multer.File[] = []) {
    return withPhotos(files, ctx, async (client, record, keys, obsolete) => {
        const car = await lockCar(carId, client);
        if (!car || car.deleted_at) throw new HttpError(404, 'Car not found');
        const before = await repo.list(client, carId);
        if (change.action === 'add') {
            if (before.length + keys.length > 10) throw new HttpError(409, 'Car photo limit exceeded');
            await repo.append(client, carId, keys, before.length);
        } else if (change.action === 'order') {
            if (before.length !== change.ids.length || before.some(row => !change.ids.includes(row.id))) {
                throw new HttpError(409, 'Photo list changed or incomplete');
            }
            await repo.reorder(client, carId, change.ids);
        } else {
            const target = before.find(row => row.id === change.id);
            if (!target) throw new HttpError(404, 'Photo not found');
            if (change.action === 'primary') {
                await repo.primary(client, carId, target.id);
            } else {
                obsolete.push(target.object_key);
                if (change.action === 'replace') {
                    await repo.replace(client, carId, target.id, keys[0]!);
                } else {
                    await repo.remove(client, carId, target.id);
                    const rest = before.filter(row => row.id !== target.id).map(row => row.id);
                    await repo.reorder(client, carId, rest);
                    if (target.is_primary && rest[0]) await repo.primary(client, carId, rest[0]);
                }
            }
        }
        const after = await repo.list(client, carId);
        const summary = (rows: repo.Photo[]) => ({
            photo_ids: rows.map(row => row.id), primary_photo_id: rows.find(row => row.is_primary)?.id ?? null
        });
        const previous = summary(before);
        const current = summary(after);
        if (change.action === 'replace' || JSON.stringify(previous) !== JSON.stringify(current)) {
            record({ action: 'car.photos_changed', entity_id: carId, old_values: previous, new_values: current,
                metadata: { operation: change.action, ...('id' in change ? { photo_id: change.id } : {}) } });
        }
        return gallery(after, car.image_url);
    });
}
