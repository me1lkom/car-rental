-- Up Migration
CREATE TABLE car_photos (
    id SERIAL PRIMARY KEY,
    car_id INTEGER NOT NULL REFERENCES cars(car_id) ON DELETE CASCADE,
    object_key TEXT NOT NULL UNIQUE,
    sort_order SMALLINT NOT NULL CHECK (sort_order BETWEEN 0 AND 9),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (car_id, sort_order) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX car_photos_one_primary ON car_photos(car_id) WHERE is_primary;

-- Down Migration
DROP TABLE car_photos;
