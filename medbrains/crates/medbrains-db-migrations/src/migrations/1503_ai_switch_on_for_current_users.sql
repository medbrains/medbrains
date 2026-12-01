-- ====================================================================
-- Migration: 1503_ai_switch_on_for_current_users.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- A hospital's AI switch (tenant_settings ai/config.assistant_enabled) now
-- means off unless it is true (gateway decision D2). Until now a missing
-- switch meant on, so every hospital that uses AI today is switched on here
-- and nothing changes for it: one with AI settings saved, an assistant
-- conversation or a dictation session. A hospital that turned AI off keeps it
-- off; a new hospital starts with it off.
--
-- The provider "anthropic" is also cleared: the old settings screen wrote it
-- on every save (it was the only choice), so it was never a decision, and it
-- overrode the server's AI_PROVIDER. Those hospitals follow their server
-- again. Every other key is kept. Runs tenant by tenant under that tenant's
-- own RLS context.

DO $$
DECLARE
    t record;
BEGIN
    FOR t IN
        SELECT id AS tenant_id FROM public.tenants
         WHERE EXISTS (SELECT 1 FROM public.tenant_settings s
                        WHERE s.tenant_id = tenants.id AND s.category = 'ai'
                          AND s.key = 'config' AND s.deleted_at IS NULL)
            OR EXISTS (SELECT 1 FROM public.ai_conversations c WHERE c.tenant_id = tenants.id)
            OR EXISTS (SELECT 1 FROM public.dictation_sessions d WHERE d.tenant_id = tenants.id)
    LOOP
        PERFORM set_config('app.tenant_id', t.tenant_id::text, true);
        INSERT INTO public.tenant_settings (tenant_id, category, key, value)
        VALUES (t.tenant_id, 'ai', 'config', '{"assistant_enabled": true}')
        ON CONFLICT (tenant_id, category, key) DO UPDATE
           SET value = CASE WHEN tenant_settings.deleted_at IS NULL
                                 AND jsonb_typeof(tenant_settings.value) = 'object'
                            THEN '{"assistant_enabled": true}'::jsonb || tenant_settings.value
                            ELSE '{"assistant_enabled": true}'::jsonb END,
               deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = now();
    END LOOP;
    FOR t IN
        SELECT tenant_id FROM public.tenant_settings
         WHERE category = 'ai' AND key = 'config' AND value->>'provider' = 'anthropic'
    LOOP
        PERFORM set_config('app.tenant_id', t.tenant_id::text, true);
        UPDATE public.tenant_settings SET value = value - 'provider', updated_at = now()
         WHERE tenant_id = t.tenant_id AND category = 'ai' AND key = 'config';
    END LOOP;
    PERFORM set_config('app.tenant_id', '', true);
END $$;
