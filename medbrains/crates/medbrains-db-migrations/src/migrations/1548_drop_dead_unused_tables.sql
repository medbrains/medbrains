-- ====================================================================
-- Migration: 1548_drop_dead_unused_tables.sql
-- RLS-Posture: not-applicable
-- Tenant-Column: N/A
-- New-Tables: none
-- Drops: age_estimations, approval_delegations, calibration_agencies, camp_referral_plans, claim_procedures, comm_escalation_rules, cylinder_storage_summary, death_other_conditions, drug_catalog, education_materials, gas_incidents, histopath_results, insurance_companies, inventory_catalog, lab_critical_value_metrics, lab_performance_metrics, lab_pt_results, lab_qc_metrics, lab_tat_metrics, leave_applications, leave_types, master_config, mlc_samples, module_sidecars, multi_doctor_appointments, nabl_scope_of_accreditation, package_additional_charges, package_bills, package_exclusions, package_exclusions_used, patient_education, pcpndt_equipment, pcpndt_form_f_compliance, pcpndt_inspections, pcpndt_procedure_summary, pcpndt_qualified_personnel, peso_inspections, prescription_medications, quality_document_versions, quality_indicator_data, rca_actions, rca_data_sources, rca_reports, rca_root_causes, rca_team_members, stock_transfer_items, stock_transfers, tat_alerts, tds_certificates, tpa_companies, training_attendance, trainings
-- ====================================================================
-- Drop 52 dead, zero-reference tables (#5970; also removes 17 dead
-- `double precision` money columns tracked in #5969).
--
-- Why this is safe:
--   * Zero references across `crates/`, `apps/`, `packages/`, and `scripts/`.
--   * Zero incoming foreign keys from any live table in `public`.
--   * Zero views or PL/pgSQL functions referencing any of these tables.
--   * Leaves all live sibling tables intact (`patient_insurances`,
--     `ipd_discharge_tat_log`, `ipd_intake_output`, `intake_output`).
--
-- Idempotent: `DROP TABLE IF EXISTS ... CASCADE` removes only each dead
-- table's own policies, indexes, triggers, and intra-dead FKs.

SET LOCAL lock_timeout = '5s';

-- 32 dead tables from 0330_print_data.sql (children before parents where applicable)
DROP TABLE IF EXISTS public.package_exclusions_used CASCADE;
DROP TABLE IF EXISTS public.package_exclusions CASCADE;
DROP TABLE IF EXISTS public.package_additional_charges CASCADE;
DROP TABLE IF EXISTS public.package_bills CASCADE;
DROP TABLE IF EXISTS public.stock_transfer_items CASCADE;
DROP TABLE IF EXISTS public.rca_actions CASCADE;
DROP TABLE IF EXISTS public.rca_data_sources CASCADE;
DROP TABLE IF EXISTS public.rca_root_causes CASCADE;
DROP TABLE IF EXISTS public.rca_team_members CASCADE;
DROP TABLE IF EXISTS public.calibration_agencies CASCADE;
DROP TABLE IF EXISTS public.claim_procedures CASCADE;
DROP TABLE IF EXISTS public.cylinder_storage_summary CASCADE;
DROP TABLE IF EXISTS public.drug_catalog CASCADE;
DROP TABLE IF EXISTS public.education_materials CASCADE;
DROP TABLE IF EXISTS public.gas_incidents CASCADE;
DROP TABLE IF EXISTS public.insurance_companies CASCADE;
DROP TABLE IF EXISTS public.inventory_catalog CASCADE;
DROP TABLE IF EXISTS public.lab_critical_value_metrics CASCADE;
DROP TABLE IF EXISTS public.lab_performance_metrics CASCADE;
DROP TABLE IF EXISTS public.lab_pt_results CASCADE;
DROP TABLE IF EXISTS public.lab_tat_metrics CASCADE;
DROP TABLE IF EXISTS public.leave_types CASCADE;
DROP TABLE IF EXISTS public.mlc_samples CASCADE;
DROP TABLE IF EXISTS public.nabl_scope_of_accreditation CASCADE;
DROP TABLE IF EXISTS public.pcpndt_form_f_compliance CASCADE;
DROP TABLE IF EXISTS public.pcpndt_inspections CASCADE;
DROP TABLE IF EXISTS public.pcpndt_procedure_summary CASCADE;
DROP TABLE IF EXISTS public.pcpndt_qualified_personnel CASCADE;
DROP TABLE IF EXISTS public.peso_inspections CASCADE;
DROP TABLE IF EXISTS public.prescription_medications CASCADE;
DROP TABLE IF EXISTS public.tpa_companies CASCADE;
DROP TABLE IF EXISTS public.trainings CASCADE;

-- 20 other dead zero-reference tables
DROP TABLE IF EXISTS public.age_estimations CASCADE;
DROP TABLE IF EXISTS public.approval_delegations CASCADE;
DROP TABLE IF EXISTS public.camp_referral_plans CASCADE;
DROP TABLE IF EXISTS public.comm_escalation_rules CASCADE;
DROP TABLE IF EXISTS public.death_other_conditions CASCADE;
DROP TABLE IF EXISTS public.histopath_results CASCADE;
DROP TABLE IF EXISTS public.lab_qc_metrics CASCADE;
DROP TABLE IF EXISTS public.leave_applications CASCADE;
DROP TABLE IF EXISTS public.master_config CASCADE;
DROP TABLE IF EXISTS public.module_sidecars CASCADE;
DROP TABLE IF EXISTS public.multi_doctor_appointments CASCADE;
DROP TABLE IF EXISTS public.patient_education CASCADE;
DROP TABLE IF EXISTS public.pcpndt_equipment CASCADE;
DROP TABLE IF EXISTS public.quality_document_versions CASCADE;
DROP TABLE IF EXISTS public.quality_indicator_data CASCADE;
DROP TABLE IF EXISTS public.rca_reports CASCADE;
DROP TABLE IF EXISTS public.stock_transfers CASCADE;
DROP TABLE IF EXISTS public.tat_alerts CASCADE;
DROP TABLE IF EXISTS public.tds_certificates CASCADE;
DROP TABLE IF EXISTS public.training_attendance CASCADE;
