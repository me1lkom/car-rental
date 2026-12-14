import type { Request } from 'express';
import type { AuditContext } from '../types/audit.js';
import { HttpError } from '../middleware/error-handler.js';
import { reasonSchema } from '../schemas/audit.schema.js';

export function auditContext(req: Request, reason?: 'required' | 'optional'): AuditContext {
    let value;
    if (reason === 'required' || (reason === 'optional' && req.body?.reason !== undefined)) {
        const validation = reasonSchema.safeParse(req.body?.reason);
        if (!validation.success) throw new HttpError(400, 'Reason must contain 1 to 500 characters');
        value = validation.data;
    }
    return {
        actor_type: req.user ? 'user' : 'system',
        actor_id: req.user?.user_id ?? null,
        actor_role: req.user?.role ?? null,
        request_id: String(req.id),
        log: req.log,
        reason: value
    };
}
