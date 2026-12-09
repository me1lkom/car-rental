import type { Request, Response, NextFunction } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { sendError } from "../middleware/error-handler.js";


export function checkInternalAuth(
    req: Request,
    res: Response,
    next: NextFunction
) {
    const token = process.env.INTERNAL_SERVICE_TOKEN;

    if (!token) {
        return sendError(res, 500, 'Invalid service configuration');
    }

    const authorization = req.headers.authorization;

    if (!authorization) {
        return sendError(res, 401, 'Unauthorized');
    }

    const expected = Buffer.from(`Bearer ${token}`);
    const received = Buffer.from(authorization);

    if (
        expected.length !== received.length ||
        !timingSafeEqual(expected, received)
    ) {
        return sendError(res, 401, 'Unauthorized');
    }

    next();
}