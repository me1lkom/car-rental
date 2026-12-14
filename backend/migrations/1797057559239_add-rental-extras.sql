-- Up Migration

CREATE TABLE extras (
    extra_id SERIAL PRIMARY KEY,
    code VARCHAR(32) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    price INTEGER NOT NULL CHECK (price > 0),
    pricing_type VARCHAR(20) NOT NULL
        CHECK (pricing_type IN ('fixed', 'per_day'))
);

INSERT INTO extras (code, name, price, pricing_type) VALUES
    ('child_seat', 'Детское кресло', 300, 'per_day'),
    ('booster', 'Детский бустер', 200, 'per_day'),
    ('additional_driver', 'Дополнительный водитель', 1000, 'fixed'),
    ('delivery', 'Доставка автомобиля', 5000, 'fixed'),
    ('return_delivery', 'Возврат по адресу', 5000, 'fixed');

CREATE TABLE rental_extras (
    rental_id INTEGER NOT NULL
        REFERENCES rentals(rental_id) ON DELETE CASCADE,
    extra_id INTEGER NOT NULL
        REFERENCES extras(extra_id) ON DELETE RESTRICT,

    PRIMARY KEY (rental_id, extra_id)
);

ALTER TABLE rentals
    ADD COLUMN delivery_address VARCHAR(500),
    ADD COLUMN delivery_time TIME,
    ADD COLUMN return_address VARCHAR(500),
    ADD COLUMN return_time TIME;


-- Down Migration

ALTER TABLE rentals
    DROP COLUMN delivery_address,
    DROP COLUMN delivery_time,
    DROP COLUMN return_address,
    DROP COLUMN return_time;

DROP TABLE rental_extras;
DROP TABLE extras;