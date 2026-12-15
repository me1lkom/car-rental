-- Up Migration
ALTER TABLE payments
    ADD COLUMN return_url TEXT,
    ADD COLUMN last_checked_at TIMESTAMPTZ;

-- Down Migration
ALTER TABLE payments
    DROP COLUMN last_checked_at,
    DROP COLUMN return_url;
