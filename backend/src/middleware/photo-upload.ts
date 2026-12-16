import type { Request, Response } from 'express';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import multer from 'multer';
import { HttpError } from './error-handler.js';

export const maxBytes = 10 * 1024 * 1024;
let active = 0;

// Слот занят до конца обработки файлов, даже если клиент разорвал соединение.
export async function withUpload<T>(
    req: Request, res: Response, field: 'photos' | 'photo',
    operation: (files: Express.Multer.File[]) => Promise<T>
) {
    if (!req.is('multipart/form-data')) throw new HttpError(415, 'Expected multipart/form-data');
    if (active >= 2) throw new HttpError(503, 'Photo processing busy');
    active++;
    let dir: string | undefined;
    try {
        dir = await mkdtemp(join(tmpdir(), 'vela-photo-'));
        const count = field === 'photos' ? 10 : 1;
        const parse = multer({
            dest: dir,
            // Busboy сигнализирует о достижении границы, включая точное равенство.
            limits: { fileSize: maxBytes + 1, files: count, fields: 18, fieldSize: 4096,
                fieldNameSize: 64, parts: count + 19 }
        }).array(field, count);
        await new Promise<void>((resolve, reject) => {
            parse(req, res, error => {
                if (!error) return resolve();
                if (error instanceof multer.MulterError && error.code !== 'LIMIT_UNEXPECTED_FILE') {
                    return reject(new HttpError(413, 'Multipart limit exceeded'));
                }
                if (error.code === 'ENOSPC' || error.code === 'EACCES') return reject(error);
                reject(new HttpError(400, 'Invalid multipart upload'));
            });
        });
        const files = req.files;
        if (!Array.isArray(files) || !files.length) throw new HttpError(400, 'Photo required');
        if (files.some(file => file.size > maxBytes)) throw new HttpError(413, 'File too large');
        return await operation(files);
    } finally {
        if (dir) await rm(dir, { recursive: true, force: true }).catch(() =>
            req.log.warn({ event: 'photo.temp_cleanup_failed', request_id: req.id }));
        active--;
    }
}
