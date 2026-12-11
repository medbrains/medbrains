-- ====================================================================
-- Migration: 1517_verify_invoices_list_index_valid.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- 1513_invoices_list_index.sql used CONCURRENTLY with IF NOT EXISTS (immutable
-- once merged). Fail loudly if an interrupted build left the index INVALID.
SET LOCAL lock_timeout = '5s';
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_index i ON i.indexrelid = c.oid
        WHERE n.nspname = 'public' AND c.relname = 'idx_invoices_tenant_created_live' AND i.indisvalid
    ) THEN
        RAISE EXCEPTION 'idx_invoices_tenant_created_live is missing or INVALID; run DROP INDEX CONCURRENTLY public.idx_invoices_tenant_created_live and rebuild concurrently';
    END IF;
END $$;
