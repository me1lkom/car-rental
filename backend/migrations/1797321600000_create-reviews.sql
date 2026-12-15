-- Up Migration
CREATE TABLE reviews (
    review_id SERIAL PRIMARY KEY,
    rental_id INTEGER NOT NULL UNIQUE REFERENCES rentals(rental_id),
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT NOT NULL CHECK (char_length(btrim(comment)) BETWEEN 10 AND 1000),
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','published','rejected','hidden')),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    moderated_by INTEGER REFERENCES users(user_id),
    moderated_at TIMESTAMPTZ,
    reason_code VARCHAR(50) CHECK (reason_code IN
        ('insults','personal_data','spam','advertising','off_topic','inappropriate','moderation_error')),
    reason VARCHAR(500) CHECK (btrim(reason) <> ''),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    published_at TIMESTAMPTZ,
    CHECK ((status = 'pending') = (moderated_by IS NULL)),
    CHECK ((status = 'pending') = (moderated_at IS NULL)),
    CHECK ((status IN ('rejected','hidden')) = (reason_code IS NOT NULL)),
    CHECK ((status IN ('rejected','hidden')) = (reason IS NOT NULL)),
    CHECK ((status IN ('published','hidden')) = (published_at IS NOT NULL))
);
CREATE INDEX reviews_queue_idx ON reviews(status, updated_at, review_id);
CREATE INDEX reviews_public_idx ON reviews(published_at DESC, review_id DESC) WHERE status = 'published';

-- Down Migration
DROP TABLE reviews;
