-- ====================================================================
-- Migration: 1538_audit_log_correlation_index.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: none
-- ====================================================================
-- Index audit_log on (tenant_id, correlation_id) for request-scoped audit
-- lookups (#5971). Created on the partitioned parent so every existing and
-- future monthly partition inherits it automatically.

SET LOCAL lock_timeout = '5s';

-- squawk-ignore require-concurrent-index-creation -- PostgreSQL forbids CONCURRENTLY on partitioned parent public.audit_log (mirrors 1492_audit_chain_head_index.sql).
CREATE INDEX IF NOT EXISTS idx_audit_log_tenant_correlation
    ON public.audit_log (tenant_id, correlation_id)
    WHERE correlation_id IS NOT NULL;
