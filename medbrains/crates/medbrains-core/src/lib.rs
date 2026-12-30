//! # medbrains-core
//!
//! Domain types and business entities for the hospital management system.
//! This crate has **zero framework dependencies** — it defines the core data model
//! shared by the server, database, and client layers.
//!
//! ## Modules
//!
//! - [`patient`] — Patient demographics, UHID, registration
//! - [`auth`] — Authentication claims and role definitions
//! - [`tenant`] — Multi-tenant context and tenant metadata
//! - [`billing`] — Charges, invoices, payment types
//! - [`lab`] — Lab orders, test panels, result types
//! - [`ipd`] — Inpatient admissions, bed assignments, discharge
//! - [`consultation`] / [`encounter`] — OPD visits, clinical encounters
//! - [`workflow`] — Workflow templates and step definitions
//! - [`audit`] — Audit log entry types with SHA-256 chain

pub mod access;
pub mod agentic;
pub mod agentic_billing;
#[cfg(test)]
mod agentic_billing_tests;
pub mod agentic_lab;
#[cfg(test)]
mod agentic_lab_tests;
pub mod agentic_pharmacy;
#[cfg(test)]
mod agentic_pharmacy_tests;
pub mod agentic_radiology;
#[cfg(test)]
mod agentic_radiology_tests;
pub mod agentic_telemetry;
#[cfg(test)]
mod agentic_telemetry_tests;
#[cfg(test)]
mod agentic_tests;
pub mod ai_drug_check;
pub mod ai_guard;
pub mod ai_history;
pub mod ai_redact;
pub mod ai_widgets;
pub mod allergy;
pub mod ambulance;
pub mod analytics;
pub mod appointment;
pub mod assurance;
pub mod audit;
pub mod audit_sink;
pub mod auth;
pub mod bedside_portal;
pub mod billing;
pub mod blood_bank;
pub mod bme;
pub mod body_site;
pub mod boundary_filter;
pub mod bricks;
pub mod camp;
pub mod case_mgmt;
pub mod cds;
pub mod clinical_events;
#[cfg(test)]
mod clinical_safety_tests;
pub mod cms;
pub mod command_center;
pub mod communications;
pub mod config;
pub mod connectors;
pub mod consent;
pub mod consultation;
pub mod country_packs;
pub mod crossmatch_print;
pub mod cssd;
pub mod dashboard;
pub mod department;
pub mod deploy_mode;
pub mod device;
pub mod diagnosis_coding;
pub mod diet;
pub mod document;
pub mod dose_safety;
pub mod emergency;
pub mod encounter;
pub mod facilities_mgmt;
pub mod facility;
pub mod fatigue;
pub mod form;
pub mod form_template;
pub mod front_office;
pub mod geo;
pub mod geofence;
pub mod gst_invoice_print;
pub mod housekeeping;
pub mod hr;
pub mod icu;
pub mod immunization;
pub mod indent;
pub mod indic;
pub mod infection_control;
pub mod insurance;
pub mod integration;
pub mod inventory;
pub mod ipd;
pub mod it_security;
pub mod jwt_signer;
pub mod lab;
pub mod lms;
pub mod mar_schedule;
pub mod mrd;
pub mod multi_hospital;
pub mod news;
pub mod nhcx;
pub mod nhcx_wire;
pub mod notes;
pub mod object_store;
pub mod occ_health;
pub mod onboarding;
pub mod opd_card_print;
pub mod orchestration;
pub mod order_set;
pub mod ot;
pub mod patient;
#[cfg(test)]
mod patient_compat_tests;
pub mod payment;
pub mod peer_sync;
pub mod permissions;
pub mod perms_block;
pub mod pharmacy;
pub mod pharmacy_delivery;
pub mod pharmacy_holds;
pub mod pharmacy_phase2;
pub mod pharmacy_phase3;
pub mod pharmacy_returns;
pub mod pharmacy_storefront;
pub mod pharmacy_substitution;
pub mod print_data;
pub mod privacy;
pub mod procurement;
pub mod provenance;
pub mod quality;
pub mod quality_target;
pub mod radiology;
pub mod regulatory;
pub mod reports;
pub mod retrospective;
pub mod rx_refills;
#[cfg(test)]
mod safety_props_tests;
pub mod scheduling;
pub mod screen;
pub mod secrets;
pub mod security;
pub mod sequence;
pub mod signature;
pub mod simulator;
pub mod specialty;
pub mod synonyms;
pub mod telemedicine;
pub mod tenant;
pub mod topology;
pub mod user;
pub mod utilization_review;
pub mod vendor;
pub mod verhoeff;
pub mod workflow;
