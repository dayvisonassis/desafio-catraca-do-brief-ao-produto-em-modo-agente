-- F02: eventos. O estado `cancelled` existe no modelo e é atingido pela F07.
-- A regra "data no futuro" (R01) fica na aplicação: o evento pode ficar no passado com o tempo.

CREATE TABLE events (
    id TEXT PRIMARY KEY,
    organizer_id TEXT NOT NULL CONSTRAINT fk_events_organizer REFERENCES users (id),
    name VARCHAR(120) NOT NULL CONSTRAINT ck_events_name_not_blank CHECK (length(btrim(name)) > 0),
    starts_at TIMESTAMPTZ NOT NULL,
    venue VARCHAR(200) NOT NULL CONSTRAINT ck_events_venue_not_blank CHECK (length(btrim(venue)) > 0),
    capacity INTEGER NOT NULL CONSTRAINT ck_events_capacity CHECK (capacity BETWEEN 1 AND 100000),
    price_cents INTEGER NOT NULL CONSTRAINT ck_events_price_cents CHECK (price_cents BETWEEN 1 AND 10000000),
    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CONSTRAINT ck_events_status CHECK (status IN ('draft', 'published', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_events_organizer_starts_at ON events (organizer_id, starts_at);
CREATE INDEX ix_events_on_sale_starts_at ON events (starts_at) WHERE status = 'published';
