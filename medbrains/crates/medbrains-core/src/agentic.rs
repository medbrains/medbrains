//! Deterministic base agentic autonomy engine for clinical OPD workflows.
//!
//! Provides the module autonomy switchboard (fail-safe [`AutonomyMode::Off`] default),
//! immovable statutory hard locks, deterministic clinical triage classification, and
//! order-aware OPD lifecycle evaluation.

use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Execution autonomy mode for an individual hospital workflow module.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum AutonomyMode {
    /// Fail-safe default: no automated transitions or drafts are executed.
    #[default]
    Off,
    /// Prepares a deterministic draft or prompt for explicit staff confirmation.
    DraftAndConfirm,
    /// Executes eligible low-risk transitions automatically without click-through.
    HandsFree,
}

/// Hospital workflow modules governed by the agentic autonomy switchboard.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum AutonomyModule {
    RegistrationIntake,
    TriageVitals,
    OpdLifecycle,
    LabNormalDispatch,
    PharmacyStaging,
    HousekeepingTurnover,
}

/// Clinical and statutory checkpoints that can never run in [`AutonomyMode::HandsFree`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum StatutoryHardLock {
    ControlledSubstanceDispense,
    StatutoryDiagnosticForm,
    BloodCrossmatch,
    CriticalLabValue,
    ClinicalSignOff,
}

impl StatutoryHardLock {
    /// Concise clinical and regulatory rationale for why this lock cannot be bypassed.
    pub const fn statutory_basis(self) -> &'static str {
        match self {
            Self::ControlledSubstanceDispense => {
                "controlled substance dispensing requires licensed pharmacist verification and register sign-off"
            }
            Self::StatutoryDiagnosticForm => {
                "statutory diagnostic declarations require authorised clinician signature before imaging"
            }
            Self::BloodCrossmatch => {
                "blood crossmatch and transfusion release require two-person clinical verification"
            }
            Self::CriticalLabValue => {
                "critical laboratory values require immediate clinician read-back and escalation"
            }
            Self::ClinicalSignOff => {
                "clinical consultation records and orders require explicit clinician sign-off"
            }
        }
    }

    /// Always returns `false`: statutory locks never permit [`AutonomyMode::HandsFree`].
    pub const fn allows_hands_free(self) -> bool {
        match self {
            Self::ControlledSubstanceDispense
            | Self::StatutoryDiagnosticForm
            | Self::BloodCrossmatch
            | Self::CriticalLabValue
            | Self::ClinicalSignOff => false,
        }
    }
}

/// Error returned when a caller requests hands-free mode on a statutory hard lock.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Error)]
#[error("statutory hard lock {lock:?} blocks {requested:?}: {basis}")]
pub struct StatutoryLockError {
    pub lock: StatutoryHardLock,
    pub requested: AutonomyMode,
    pub basis: &'static str,
}

/// Per-module autonomy policy with fail-safe [`AutonomyMode::Off`] defaults.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct AutonomyPolicy {
    pub registration_intake: AutonomyMode,
    pub triage_vitals: AutonomyMode,
    pub opd_lifecycle: AutonomyMode,
    pub lab_normal_dispatch: AutonomyMode,
    pub pharmacy_staging: AutonomyMode,
    pub housekeeping_turnover: AutonomyMode,
}

impl AutonomyPolicy {
    /// Constructs a policy with every module set to fail-safe [`AutonomyMode::Off`].
    pub const fn new() -> Self {
        Self {
            registration_intake: AutonomyMode::Off,
            triage_vitals: AutonomyMode::Off,
            opd_lifecycle: AutonomyMode::Off,
            lab_normal_dispatch: AutonomyMode::Off,
            pharmacy_staging: AutonomyMode::Off,
            housekeeping_turnover: AutonomyMode::Off,
        }
    }

    /// Updates the autonomy mode configured for a single workflow module.
    pub const fn set_module_mode(&mut self, module: AutonomyModule, mode: AutonomyMode) {
        match module {
            AutonomyModule::RegistrationIntake => self.registration_intake = mode,
            AutonomyModule::TriageVitals => self.triage_vitals = mode,
            AutonomyModule::OpdLifecycle => self.opd_lifecycle = mode,
            AutonomyModule::LabNormalDispatch => self.lab_normal_dispatch = mode,
            AutonomyModule::PharmacyStaging => self.pharmacy_staging = mode,
            AutonomyModule::HousekeepingTurnover => self.housekeeping_turnover = mode,
        }
    }

    /// Returns the configured autonomy mode for the requested workflow module.
    pub const fn mode_for(&self, module: AutonomyModule) -> AutonomyMode {
        match module {
            AutonomyModule::RegistrationIntake => self.registration_intake,
            AutonomyModule::TriageVitals => self.triage_vitals,
            AutonomyModule::OpdLifecycle => self.opd_lifecycle,
            AutonomyModule::LabNormalDispatch => self.lab_normal_dispatch,
            AutonomyModule::PharmacyStaging => self.pharmacy_staging,
            AutonomyModule::HousekeepingTurnover => self.housekeeping_turnover,
        }
    }

    /// Rejects any attempt to run a [`StatutoryHardLock`] in [`AutonomyMode::HandsFree`].
    pub const fn try_unlock_statutory(
        lock: StatutoryHardLock,
        requested: AutonomyMode,
    ) -> Result<(), StatutoryLockError> {
        if matches!(requested, AutonomyMode::HandsFree) && !lock.allows_hands_free() {
            return Err(StatutoryLockError {
                lock,
                requested,
                basis: lock.statutory_basis(),
            });
        }
        Ok(())
    }
}

/// Vitals and presenting red-flag inputs for deterministic triage classification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct TriageVitalsInput {
    pub spo2_pct: Option<u8>,
    pub systolic_bp: Option<u16>,
    pub heart_rate: Option<u16>,
    pub temp_tenths_c: Option<u16>,
    pub red_flag_symptom: bool,
}

/// Deterministic clinical triage acuity bucket.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TriageAcuity {
    RedImmediate,
    YellowUrgent,
    GreenRoutine,
}

/// Output of [`classify_triage`] with acuity tier, rationale, and escalation flag.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct TriageAssessment {
    pub acuity: TriageAcuity,
    pub reason: &'static str,
    pub escalate_immediately: bool,
}

/// Returns a red-tier clinical reason if any immediate-escalation threshold is breached.
const fn red_triage_reason(input: &TriageVitalsInput) -> Option<&'static str> {
    if input.red_flag_symptom {
        return Some("red-flag presenting symptom reported");
    }
    if matches!(input.spo2_pct, Some(spo2) if spo2 < 92) {
        return Some("hypoxemia: SpO2 below 92%");
    }
    if matches!(input.systolic_bp, Some(sbp) if sbp < 90) {
        return Some("hypotension: systolic BP below 90 mmHg");
    }
    if matches!(input.heart_rate, Some(hr) if hr > 130) {
        return Some("severe tachycardia: heart rate above 130 bpm");
    }
    None
}

/// Returns a yellow-tier clinical reason if any urgent-evaluation threshold is breached.
const fn yellow_triage_reason(input: &TriageVitalsInput) -> Option<&'static str> {
    if matches!(input.temp_tenths_c, Some(temp) if temp >= 383) {
        return Some("high fever: temperature at or above 38.3 C");
    }
    if matches!(input.systolic_bp, Some(sbp) if sbp >= 160) {
        return Some("hypertensive urgency: systolic BP at or above 160 mmHg");
    }
    if matches!(input.heart_rate, Some(hr) if hr >= 110) {
        return Some("tachycardia: heart rate at or above 110 bpm");
    }
    None
}

/// Deterministically classifies patient triage acuity from recorded vitals and red flags.
pub const fn classify_triage(input: &TriageVitalsInput) -> TriageAssessment {
    if let Some(reason) = red_triage_reason(input) {
        return TriageAssessment {
            acuity: TriageAcuity::RedImmediate,
            reason,
            escalate_immediately: true,
        };
    }
    if let Some(reason) = yellow_triage_reason(input) {
        return TriageAssessment {
            acuity: TriageAcuity::YellowUrgent,
            reason,
            escalate_immediately: false,
        };
    }
    TriageAssessment {
        acuity: TriageAcuity::GreenRoutine,
        reason: "vitals within routine triage thresholds",
        escalate_immediately: false,
    }
}

/// Inputs governing the order-aware OPD encounter lifecycle state machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct OpdLifecycleInput {
    pub policy_mode: AutonomyMode,
    pub clinician_signed_off: bool,
    pub pending_lab_orders: u32,
    pub pending_radiology_orders: u32,
    pub pending_pharmacy_orders: u32,
    pub normal_diagnostic_results_arrived: bool,
    pub has_critical_lab_value: bool,
}

/// Deterministic next transition returned by [`evaluate_opd_lifecycle`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OpdLifecycleDecision {
    HardBlockedCriticalAlert,
    AwaitingClinicianSignOff,
    AutoCloseEncounter,
    DraftAutoClosePrompt,
    StayOpenManual,
    HoldForDiagnostics,
    QueueZeroFeeReportReview,
    HoldForPharmacyDispense,
}

/// Evaluates the next deterministic OPD lifecycle transition with hard safety precedence.
pub const fn evaluate_opd_lifecycle(input: &OpdLifecycleInput) -> OpdLifecycleDecision {
    if input.has_critical_lab_value {
        return OpdLifecycleDecision::HardBlockedCriticalAlert;
    }
    if !input.clinician_signed_off {
        return OpdLifecycleDecision::AwaitingClinicianSignOff;
    }
    if matches!(input.policy_mode, AutonomyMode::Off) {
        return OpdLifecycleDecision::StayOpenManual;
    }
    let pending_diagnostics = input.pending_lab_orders > 0 || input.pending_radiology_orders > 0;
    if input.normal_diagnostic_results_arrived && !pending_diagnostics {
        return OpdLifecycleDecision::QueueZeroFeeReportReview;
    }
    if pending_diagnostics {
        return OpdLifecycleDecision::HoldForDiagnostics;
    }
    if input.pending_pharmacy_orders > 0 {
        return OpdLifecycleDecision::HoldForPharmacyDispense;
    }
    match input.policy_mode {
        AutonomyMode::HandsFree => OpdLifecycleDecision::AutoCloseEncounter,
        AutonomyMode::DraftAndConfirm => OpdLifecycleDecision::DraftAutoClosePrompt,
        AutonomyMode::Off => OpdLifecycleDecision::StayOpenManual,
    }
}
