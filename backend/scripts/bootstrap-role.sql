-- Только первое назначение каждой роли на новой базе, через psql.
\set ON_ERROR_STOP on
BEGIN;
LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE;
WITH promoted AS (
    UPDATE users SET role_id = target.role_id
    FROM roles AS target
    WHERE target.name = :'role_name' AND target.name IN ('admin', 'manager')
      AND users.email = lower(:'email') AND users.blocked_at IS NULL
      AND users.role_id = (SELECT role_id FROM roles WHERE name = 'client')
      AND NOT EXISTS (SELECT 1 FROM users u WHERE u.role_id = target.role_id)
    RETURNING users.user_id
), revoked AS (
    DELETE FROM refresh_sessions WHERE user_id IN (SELECT user_id FROM promoted)
)
INSERT INTO audit_logs (actor_type, action, entity_type, entity_id, old_values, new_values, request_id)
SELECT 'system', 'user.role_changed', 'user', user_id, '{"role":"client"}',
       jsonb_build_object('role', :'role_name'::text), gen_random_uuid()
FROM promoted RETURNING entity_id AS user_id
\gset
COMMIT;
\echo 'Роль' :role_name 'назначена пользователю' :user_id
