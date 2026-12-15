import type { AuditContext } from '../types/audit.js';
import { withAudit } from './audit.service.js';

import type { NewUser, UpdateUser, NewUserRecord, PasswordChange, UsersFilter } from '../schemas/users.schema.js';
import {
    lockUser,
    isLastAdmin,
    getUsers as getUsersRepository,
    createUser as createUserRepository,
    getUserById as getUserByIdRepository,
    updateUser as updateUserRepository,
    blockUser as blockUserRepository,
    deleteSession as deleteSessionRepository,
    unblockUser as unblockUserRepository,
    changeUserPassword as changeUserPasswordRepository,
    returnPassword as returnPasswordRepository
} from '../repositories/users.repository.js';
import bcrypt from 'bcrypt';



export async function getUsers(filters: UsersFilter) {
    const result = await getUsersRepository(filters);

    return {
        items: result.users,
        pagination: {
            total: result.total,
            limit: filters.limit,
            offset: filters.offset,
            has_more: filters.offset + result.users.length < result.total
        }
    };
}

export async function createUser(user: NewUser, ctx: AuditContext) {

    const passwordHash = await bcrypt.hash(user.password, 12);

    const { password, ...userData } = user;

    const userRecord: NewUserRecord = {
        ...userData,
        password_hash: passwordHash
    };

    try {
        const createdUser = await withAudit(ctx, async (client, record) => {
            const created = await createUserRepository(userRecord, client);
            record({ action: ctx.actor_type === 'user' ? 'user.created' : 'user.registered',
                entity_id: created.user_id });
            return created;
        });

        return {
            ok: true,
            user: createdUser
        } as const;
    } catch (error: unknown) {
        if (
            error instanceof Error &&
            'code' in error &&
            error.code === '23505' &&
            'constraint' in error
        ) {
            if (error.constraint === 'users_email_key') {
                return {
                    ok: false,
                    reason: 'EMAIL_ALREADY_EXISTS'
                } as const;
            }

            if (error.constraint === 'users_phone_key') {
                return {
                    ok: false,
                    reason: 'PHONE_ALREADY_EXISTS'
                } as const;
            }
        }

        throw error;
    }
}

export async function getUserById(id: number) {
    return await getUserByIdRepository(id);
}

export async function updateUser(id: number, updates: UpdateUser, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {
        const before = await lockUser(id, client);
        const user = await updateUserRepository(id, updates, client);
        if (!user) return user;
        const fields = ['name', 'surname', 'email', 'phone'].filter(key => before[key] !== user[key]);
        if (fields.length) record({
            action: fields.some(f => f === 'email' || f === 'phone') ? 'user.contacts_changed' : 'user.updated',
            entity_id: id, metadata: { changed_fields: fields }
        });
        return user;
    });
}

export async function blockUser(id: number, ctx: AuditContext) {
    const result = await withAudit(ctx, async (client, record) => {
        if (await isLastAdmin(id, client)) {
            return { ok: false, reason: 'LAST_ADMIN' } as const;
        }
        const blockUser = await blockUserRepository(id, client);
        if (!blockUser) {
            return {
                ok: false,
                reason: 'INVALID_USER_BLOCK'
            } as const;
        };

        await deleteSessionRepository(id, client);
        record({ action: 'user.blocked', entity_id: id,
            old_values: { blocked: false }, new_values: { blocked: true } });

        return {
            ok: true,
            user: blockUser
        } as const;

    });
    if (result.ok) ctx.log.info({ event: 'auth.session_revoked', entity_id: id });
    return result;
}

export async function unblockUser(id: number, ctx: AuditContext) {
    return withAudit(ctx, async (client, record) => {
        const user = await unblockUserRepository(id, client);
        if (user) record({ action: 'user.unblocked', entity_id: id,
            old_values: { blocked: true }, new_values: { blocked: false } });
        return user;
    });
}

export async function changeUserPassword(id: number, password: PasswordChange, ctx: AuditContext) {
    const userData = await returnPasswordRepository(id);

    if (!userData) {
        return {
            ok: false,
            reason: 'USER_NOT_FOUND'
        } as const;
    }

    const isPasswordCorrect = await bcrypt.compare(password.currentPassword, userData.password_hash);

    if (!isPasswordCorrect) {
        return {
            ok: false,
            reason: 'WRONG_PASSWORD'
        } as const;
    }

    const passwordHash = await bcrypt.hash(password.newPassword, 12);


    const result = await withAudit(ctx, async (client, record) => {
        const user = await changeUserPasswordRepository(id, passwordHash, client);
        if (user) record({ action: 'user.password_changed', entity_id: id });
        return user;
    });

    if (!result) {
        return {
            ok: false,
            reason: 'USER_NOT_FOUND'
        } as const;
    }

    ctx.log.info({ event: 'auth.session_revoked', entity_id: id });
    return {
        ok: true,
        user: result
    } as const;
}
