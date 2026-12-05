-- F01: contas, sessões e chaves de parceiro.

CREATE TABLE users (
    id TEXT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(254) NOT NULL CONSTRAINT ck_users_email_lower CHECK (email = lower(email)),
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL CONSTRAINT ck_users_role CHECK (role IN ('organizer', 'participant')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_users_email ON users (email);

CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    token_hash CHAR(64) NOT NULL,
    user_id TEXT NOT NULL CONSTRAINT fk_sessions_user REFERENCES users (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX ux_sessions_token_hash ON sessions (token_hash);
CREATE INDEX ix_sessions_user_id ON sessions (user_id);

CREATE TABLE partner_keys (
    id TEXT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    key_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_partner_keys_key_hash ON partner_keys (key_hash);
