-- ====================================================================
-- Migration: 1521_audit_quality_indicators.sql
-- RLS-Posture: tenant-scoped
-- Tenant-Column: tenant_id
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Audit every creation, direction/target/threshold edit, and retirement
-- on quality_indicators (#6038, MB-295).
SET LOCAL lock_timeout = '5s';
DROP TRIGGER IF EXISTS audit_quality_indicators ON public.quality_indicators;
CREATE TRIGGER audit_quality_indicators
    AFTER INSERT OR UPDATE OR DELETE ON public.quality_indicators
    FOR EACH ROW
    EXECUTE FUNCTION public.audit_trigger_func('quality');
