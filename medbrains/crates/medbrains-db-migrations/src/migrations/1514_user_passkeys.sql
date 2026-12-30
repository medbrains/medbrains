-- ====================================================================
-- Migration: 1514_user_passkeys.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: user_passkeys, user_passkey_challenges
-- Drops: none
-- ====================================================================
-- WebAuthn / FIDO2 passkeys for biometric and hardware-key clinical signing step-up.
-- Tenant-scoped with mandatory row-level security.

SET LOCAL lock_timeout = '1s';

CREATE TABLE IF NOT EXISTS user_passkeys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    credential_id TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT 'Passkey',
    cose_alg INTEGER NOT NULL,
    public_key_bytes BYTEA NOT NULL,
    sign_count BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_passkeys_tenant_cred_active
    ON user_passkeys (tenant_id, credential_id)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_passkeys_tenant_user_active
    ON user_passkeys (tenant_id, user_id)
    WHERE revoked_at IS NULL;

ALTER TABLE user_passkeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_passkeys FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_passkeys_tenant_isolation ON user_passkeys;
CREATE POLICY user_passkeys_tenant_isolation ON user_passkeys
    USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
    WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE TABLE IF NOT EXISTS user_passkey_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('register', 'step_up')),
    challenge TEXT NOT NULL,
    origin TEXT NOT NULL,
    rp_id TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_passkey_challenges_lookup
    ON user_passkey_challenges (tenant_id, user_id, purpose, created_at DESC);

ALTER TABLE user_passkey_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_passkey_challenges FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_passkey_challenges_tenant_isolation ON user_passkey_challenges;
CREATE POLICY user_passkey_challenges_tenant_isolation ON user_passkey_challenges
    USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
    WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
