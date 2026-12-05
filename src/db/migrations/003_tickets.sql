-- F03: ingressos e pagamentos do gateway simulado.
-- Vagas ocupadas = ingressos `pending` + `confirmed` (R05). O pagamento guarda o resultado e o prazo
-- decididos na compra; o worker aplica o resultado quando `due_at` vence (`processed_at` nulo até lá).

CREATE TABLE tickets (
    id TEXT PRIMARY KEY,
    code CHAR(8) NOT NULL CONSTRAINT ck_tickets_code CHECK (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
    event_id TEXT NOT NULL CONSTRAINT fk_tickets_event REFERENCES events (id),
    user_id TEXT CONSTRAINT fk_tickets_user REFERENCES users (id),
    buyer_email VARCHAR(254) NOT NULL,
    channel VARCHAR(10) NOT NULL CONSTRAINT ck_tickets_channel CHECK (channel IN ('web', 'api')),
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CONSTRAINT ck_tickets_status CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
    price_cents INTEGER NOT NULL CONSTRAINT ck_tickets_price_cents CHECK (price_cents > 0),
    checked_in BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_tickets_channel_user CHECK ((channel = 'web') = (user_id IS NOT NULL))
);
CREATE UNIQUE INDEX ux_tickets_code ON tickets (code);
CREATE INDEX ix_tickets_event_status ON tickets (event_id, status);
CREATE INDEX ix_tickets_user_created_at ON tickets (user_id, created_at DESC) WHERE user_id IS NOT NULL;

CREATE TABLE payments (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL CONSTRAINT fk_payments_ticket REFERENCES tickets (id),
    card_last4 CHAR(4) NOT NULL CONSTRAINT ck_payments_card_last4 CHECK (card_last4 ~ '^[0-9]{4}$'),
    outcome VARCHAR(10) NOT NULL CONSTRAINT ck_payments_outcome CHECK (outcome IN ('approved', 'declined')),
    due_at TIMESTAMPTZ NOT NULL,
    processed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_payments_ticket_id ON payments (ticket_id);
CREATE INDEX ix_payments_due ON payments (due_at) WHERE processed_at IS NULL;
