-- Up Migration

ALTER TABLE payments
    ADD COLUMN external_payment_id VARCHAR(100) UNIQUE,
    ADD COLUMN idempotency_key UUID NOT NULL UNIQUE
        DEFAULT gen_random_uuid(),
    ADD COLUMN confirmation_url TEXT,
    ADD COLUMN currency VARCHAR(3) NOT NULL DEFAULT 'RUB',
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE payments
    ALTER COLUMN paid_at TYPE TIMESTAMPTZ
    USING paid_at AT TIME ZONE 'UTC';

ALTER TABLE payments
    ADD CONSTRAINT payments_amount_check
        CHECK (amount > 0),
    ADD CONSTRAINT payments_status_check
        CHECK (status IN (
            'creating',
            'pending',
            'succeeded',
            'canceled'
        ));

CREATE INDEX payments_rental_id_idx
    ON payments (rental_id);

CREATE UNIQUE INDEX payments_unique_active_rental_idx
    ON payments (rental_id)
    WHERE status IN ('creating', 'pending', 'succeeded');

INSERT INTO rental_statuses (code, name)
VALUES ('payment_in_progress', 'Ожидание оплаты');


-- Down Migration

DELETE FROM rental_statuses
WHERE code = 'payment_in_progress';

DROP INDEX payments_unique_active_rental_idx;
DROP INDEX payments_rental_id_idx;

ALTER TABLE payments
    DROP CONSTRAINT payments_amount_check,
    DROP CONSTRAINT payments_status_check;

ALTER TABLE payments
    ALTER COLUMN paid_at TYPE TIMESTAMP
    USING paid_at AT TIME ZONE 'UTC';

ALTER TABLE payments
    DROP COLUMN external_payment_id,
    DROP COLUMN idempotency_key,
    DROP COLUMN confirmation_url,
    DROP COLUMN currency,
    DROP COLUMN created_at,
    DROP COLUMN updated_at;