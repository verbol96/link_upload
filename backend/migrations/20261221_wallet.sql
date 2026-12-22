BEGIN;

CREATE TABLE IF NOT EXISTS wallet_requests (
    id uuid PRIMARY KEY,
    payload jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS wallet_grants (
    id uuid PRIMARY KEY,
    client_id uuid NOT NULL REFERENCES users(id),
    original bigint NOT NULL CHECK (original > 0),
    remaining bigint NOT NULL CHECK (remaining BETWEEN 0 AND original),
    granted_at timestamptz NOT NULL,
    expires_on date NOT NULL,
    source text NOT NULL,
    comment text NOT NULL,
    actor_id uuid
);

CREATE TABLE IF NOT EXISTS wallet_events (
    id uuid PRIMARY KEY,
    grant_id uuid NOT NULL REFERENCES wallet_grants(id),
    request_id uuid REFERENCES wallet_requests(id),
    debit_id uuid REFERENCES wallet_events(id) DEFERRABLE INITIALLY DEFERRED,
    action text NOT NULL CHECK (action IN ('credit', 'debit', 'refund', 'expiry')),
    cents bigint NOT NULL CHECK (cents > 0),
    occurred_at timestamptz NOT NULL,
    comment text NOT NULL,
    actor_id uuid
);

CREATE INDEX IF NOT EXISTS wallet_grants_client_idx ON wallet_grants(client_id, expires_on);
CREATE INDEX IF NOT EXISTS wallet_grants_expiry_idx ON wallet_grants(expires_on) WHERE remaining > 0;
CREATE INDEX IF NOT EXISTS wallet_events_grant_idx ON wallet_events(grant_id, occurred_at);
CREATE INDEX IF NOT EXISTS wallet_events_debit_idx ON wallet_events(debit_id) WHERE debit_id IS NOT NULL;

CREATE OR REPLACE VIEW wallet_balances AS
SELECT client_id,
       COALESCE(SUM(remaining) FILTER (WHERE active), 0) AS balance,
       MIN(expires_on) FILTER (WHERE active) AS expiry,
       MAX(granted_at) AS last_credit
FROM (
    SELECT *, remaining > 0 AND expires_on >= (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Minsk')::date AS active
    FROM wallet_grants
) grants
GROUP BY client_id;

COMMIT;
