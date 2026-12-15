import { checkId } from '../utils/check-id.js';
import type { Request, Response, NextFunction } from "express";
import { sendError } from './error-handler.js';


export function selfCheck(req: Request, res: Response, next: NextFunction) {
    const accessedId = checkId(req.params.id);

    if (!accessedId) {
        return sendError(res, 400, 'Invalid user id');
    }

    const userId = req.user?.user_id;

    if (accessedId !== userId) {
        return sendError(res, 403, 'Forbidden access');
    }

    next();
}