import type { Request, Response } from 'express';
import { z } from 'zod';
import { checkId } from '../utils/check-id.js';
import { auditContext } from '../utils/audit-context.js';
import { HttpError } from '../middleware/error-handler.js';
import { withUpload } from '../middleware/photo-upload.js';
import { changePhotos } from '../services/car-photos.service.js';

function id(value: unknown) {
    const parsed = checkId(value);
    if (!parsed) throw new HttpError(400, 'Invalid id');
    return parsed;
}

export function upload(action: 'add' | 'replace') {
    return async (req: Request, res: Response) => {
        const carId = id(req.params.id);
        const change = action === 'add' ? { action } as const : { action, id: id(req.params.photoId) } as const;
        const result = await withUpload(req, res, action === 'add' ? 'photos' : 'photo', files => {
            if (Object.keys(req.body).length) throw new HttpError(400, 'Unexpected photo fields');
            return changePhotos(carId, change, auditContext(req), files);
        });
        res.status(action === 'add' ? 201 : 200).json(result);
    };
}

export function modify(action: 'primary' | 'remove') {
    return async (req: Request, res: Response) => {
        res.json(await changePhotos(id(req.params.id), { action, id: id(req.params.photoId) }, auditContext(req)));
    };
}

const order = z.strictObject({ photo_ids: z.array(z.int32().positive()).min(1).max(10)
    .refine(ids => new Set(ids).size === ids.length) });

export async function reorder(req: Request, res: Response) {
    const data = order.safeParse(req.body);
    if (!data.success) throw new HttpError(400, 'Invalid photo order');
    res.json(await changePhotos(id(req.params.id), { action: 'order', ids: data.data.photo_ids }, auditContext(req)));
}
