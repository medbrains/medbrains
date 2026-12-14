-- no-transaction
-- ====================================================================
-- Migration: 1539_drop_dup_idx_refresh_tokens_hash.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: idx_refresh_tokens_hash (exact duplicate of refresh_tokens_token_hash_key)
-- ====================================================================
DROP INDEX CONCURRENTLY IF EXISTS public.idx_refresh_tokens_hash;
