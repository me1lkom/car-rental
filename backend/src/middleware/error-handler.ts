import type { Response, ErrorRequestHandler } from 'express';

type HttpErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 503 | 500 | 502 | 504;

export class HttpError extends Error {
    constructor(
        public readonly status: HttpErrorStatus,
        message: string,
        public readonly details?: unknown
    ) {
        super(message);
        this.name = 'HttpError';
    }
}

export function sendError(
    res: Response,
    status: HttpErrorStatus,
    message: string,
    details?: unknown
) {
    if (status === 403 || (status === 409 && message !== 'Selected dates are unavailable' && message !== 'Dates unavailable')) {
        res.req.log.warn({ event: status === 403 ? 'auth.access_denied' : 'operation.denied',
            actor_id: res.req.user?.user_id, status });
    }
    return res.status(status).json({
        error: message,
        ...(details !== undefined ? { details } : {})
    });
}

export const errorHandler: ErrorRequestHandler = (
    err,
    req,
    res,
    next
) => {
    if (res.headersSent) {
        return next(err);
    }

    if (err instanceof HttpError) {
        return sendError(res, err.status, err.message, err.details);
    }

    // Только известные ограничения пользовательского ввода. Прочие ошибки БД остаются 500.
    if (err?.code === '23505') {
        switch (err.constraint) {
            case 'extras_code_key': return sendError(res, 409, 'Extra code already exists');
            case 'cars_license_plate_key': return sendError(res, 409, 'License plate already exists');
            case 'users_email_key': return sendError(res, 409, 'Email already registered');
            case 'users_phone_key': return sendError(res, 409, 'Phone already registered');
        }
    }
    if (err?.code === '23503' && err.table === 'cars' && [
        'cars_body_type_id_fkey', 'cars_drive_type_id_fkey', 'cars_rental_class_id_fkey',
        'cars_transmission_id_fkey', 'cars_fuel_type_id_fkey'
    ].includes(err.constraint)) {
        return sendError(res, 400, 'Unknown car attribute');
    }

    if (
        err instanceof SyntaxError &&
        'status' in err &&
        err.status === 400 &&
        'body' in err
    ) {
        return sendError(res, 400, 'Invalid JSON');
    }

    req.log.error({ event: 'request.failed', status: 500 });

    return sendError(res, 500, 'Internal server error');
};