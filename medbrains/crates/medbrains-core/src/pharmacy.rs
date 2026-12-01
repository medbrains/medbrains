use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::pharmacy_phase2::PharmacyDispensingType;

/// What a line typed instead of picked is told, on every sale and dispense
/// and by camp sync. Here so camp says it without building the pharmacy.
pub const PICK_FROM_CATALOGUE: &str = "Pick the item from the catalogue. If it is not there, \
                                       ask a pharmacist to add it with its schedule.";

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct PharmacyCatalog {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub code: String,
    pub name: String,
    pub generic_name: Option<String>,
    pub category: Option<String>,
    pub manufacturer: Option<String>,
    pub unit: Option<String>,
    pub base_price: rust_decimal::Decimal,
    pub tax_percent: rust_decimal::Decimal,
    pub current_stock: i32,
    pub reorder_level: i32,
    pub is_active: bool,
    // Regulatory fields
    pub drug_schedule: Option<String>,
    pub is_controlled: bool,
    pub inn_name: Option<String>,
    pub atc_code: Option<String>,
    pub rxnorm_code: Option<String>,
    pub snomed_code: Option<String>,
    pub formulary_status: String,
    pub aware_category: Option<String>,
    pub is_lasa: bool,
    pub lasa_group: Option<String>,
    pub max_dose_per_day: Option<String>,
    pub batch_tracking_required: bool,
    pub storage_conditions: Option<String>,
    pub black_box_warning: Option<String>,
    /// GTIN/EAN-13 or other pack barcode identifying the product. Batch and
    /// expiry are not encoded here — those live on the batch.
    pub barcode: Option<String>,
    /// Who may let a refill through on the patient's request: `pharmacy`,
    /// `doctor_approval` or `never`. Controlled drugs are never refilled.
    pub refill_policy: String,
    /// Needs refrigeration: delivered only by the hospital's runner, never by courier.
    pub needs_cold_chain: bool,
    /// Patients may order it from the online storefront; off until a
    /// pharmacist turns it on.
    pub sold_online: bool,
    /// Codeine syrups, benzodiazepines, pregabalin and the like: online they
    /// are pickup only, a unit at a time.
    pub habit_forming: bool,
    /// Charge the patient when a nurse uses it from ward stock on them. Off
    /// (the default) for overhead and bed-charge items (migration 1421).
    #[sqlx(default)]
    #[serde(default)]
    pub is_patient_billable: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct PharmacyOrder {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub prescription_id: Option<Uuid>,
    /// None for a walk-in counter sale: the column is nullable and an
    /// over-the-counter sale need not name anyone.
    pub patient_id: Option<Uuid>,
    pub encounter_id: Option<Uuid>,
    /// None for an order a patient placed online, until a pharmacist takes it on.
    pub ordered_by: Option<Uuid>,
    pub status: String,
    pub notes: Option<String>,
    // Phase 2 fields
    pub dispensing_type: PharmacyDispensingType,
    pub discharge_summary_id: Option<Uuid>,
    pub billing_package_id: Option<Uuid>,
    pub store_location_id: Option<Uuid>,
    pub interaction_check_result: Option<serde_json::Value>,
    pub dispensed_by: Option<Uuid>,
    pub dispensed_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// The patient's name and UHID, sent by the lists so a pharmacist can
    /// check identity without fetching each record; absent elsewhere.
    #[sqlx(default)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub patient_name: Option<String>,
    #[sqlx(default)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub patient_uhid: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct PharmacyOrderItem {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub order_id: Uuid,
    pub catalog_item_id: Option<Uuid>,
    pub drug_name: String,
    pub quantity: i32,
    pub unit_price: rust_decimal::Decimal,
    pub total_price: rust_decimal::Decimal,
    // Phase 2 fields
    pub batch_number: Option<String>,
    pub expiry_date: Option<NaiveDate>,
    pub batch_stock_id: Option<Uuid>,
    pub quantity_prescribed: Option<i32>,
    pub quantity_dispensed: i32,
    pub quantity_returned: i32,
    pub removed_at: Option<DateTime<Utc>>,
    pub removed_by: Option<Uuid>,
    pub remove_reason: Option<String>,
    pub created_at: DateTime<Utc>,
    /// Bought outside, not dispensed here: no catalogue item, no price.
    #[sqlx(default)]
    #[serde(default)]
    pub buy_outside: bool,
    /// Who chose or confirmed it: the prescriber, or the reviewing pharmacist.
    #[sqlx(default)]
    #[serde(default)]
    pub buy_outside_by: Option<Uuid>,
}

impl PharmacyOrderItem {
    /// Whether this line is sold here: a catalogue item, not bought outside.
    /// Only such a line is dispensed, picked, verified or billed.
    #[must_use]
    pub const fn is_sold_here(&self) -> bool {
        self.catalog_item_id.is_some() && !self.buy_outside
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct PharmacyStockTransaction {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub catalog_item_id: Uuid,
    pub transaction_type: String,
    pub quantity: i32,
    pub reference_id: Option<Uuid>,
    pub notes: Option<String>,
    pub created_by: Uuid,
    pub created_at: DateTime<Utc>,
}
