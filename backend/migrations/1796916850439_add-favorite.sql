-- Up Migration

CREATE TABLE favorite (
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    car_id INTEGER NOT NULL REFERENCES cars(car_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (user_id, car_id)
);

-- Down Migration

DROP TABLE favorite;