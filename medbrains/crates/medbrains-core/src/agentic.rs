//! Deterministic base agentic autonomy engine for clinical OPD workflows.
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Execution autonomy mode for an individual hospital workflow module.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum AutonomyMode {
    #[default]
    Off,
    DraftAndConfirm,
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
            Self::ControlledSubstanceDispense => "pharmacist verification and register sign-off",
            Self::StatutoryDiagnosticForm => "authorised clinician signature before imaging",
            Self::BloodCrossmatch => "two-person clinical verification before blood release",
            Self::CriticalLabValue => "immediate clinician read-back and escalation",
            Self::ClinicalSignOff => "explicit clinician sign-off on consults and orders",
        }
    }

    /// Always returns `false`: statutory locks never permit [`AutonomyMode::HandsFree`].
    pub const fn allows_hands_free(self) -> bool {
        let _ = self;
        false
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
        let off = AutonomyMode::Off;
        Self {
            registration_intake: off,
            triage_vitals: off,
            opd_lifecycle: off,
            lab_normal_dispatch: off,
            pharmacy_staging: off,
            housekeeping_turnover: off,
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
            let basis = lock.statutory_basis();
            return Err(StatutoryLockError {
                lock,
                requested,
                basis,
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
const fn red_triage_reason(i: &TriageVitalsInput) -> Option<&'static str> {
    match i {
        _ if i.red_flag_symptom => Some("red-flag presenting symptom reported"),
        _ if matches!(i.spo2_pct, Some(v) if v < 92) => Some("hypoxemia: SpO2 below 92%"),
        _ if matches!(i.systolic_bp, Some(v) if v < 90) => Some("hypotension: systolic BP < 90"),
        _ if matches!(i.heart_rate, Some(v) if v > 130) => Some("severe tachycardia: HR > 130 bpm"),
        _ => None,
    }
}

/// Returns a yellow-tier clinical reason if any urgent-evaluation threshold is breached.
const fn yellow_triage_reason(i: &TriageVitalsInput) -> Option<&'static str> {
    match i {
        _ if matches!(i.temp_tenths_c, Some(v) if v >= 383) => Some("high fever: temp >= 38.3 C"),
        _ if matches!(i.systolic_bp, Some(v) if v >= 160) => {
            Some("hypertensive urgency: BP >= 160")
        }
        _ if matches!(i.heart_rate, Some(v) if v >= 110) => Some("tachycardia: HR >= 110 bpm"),
        _ => None,
    }
}

/// Error returned when triage inputs are missing or physiologically out of range.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Error)]
pub enum TriageInputError {
    #[error("triage requires at least one recorded vital sign or red-flag symptom")]
    NoMeasurements,
    #[error("invalid triage measurement: {0}")]
    OutOfRange(&'static str),
}

/// Validates that at least one measurement or red flag is present and all values are in range.
const fn validate_triage_input(i: &TriageVitalsInput) -> Result<(), TriageInputError> {
    use TriageInputError as E;
    match i {
        _ if matches!(i.spo2_pct, Some(v) if v == 0 || v > 100) => {
            Err(E::OutOfRange("spo2_pct: 1..=100%"))
        }
        _ if matches!(i.systolic_bp, Some(v) if v < 30 || v > 300) => {
            Err(E::OutOfRange("systolic_bp: 30..=300"))
        }
        _ if matches!(i.heart_rate, Some(v) if v < 20 || v > 300) => {
            Err(E::OutOfRange("heart_rate: 20..=300"))
        }
        _ if matches!(i.temp_tenths_c, Some(v) if v < 250 || v > 450) => {
            Err(E::OutOfRange("temp_tenths_c: 250..=450"))
        }
        _ if i.spo2_pct.is_none()
            && i.systolic_bp.is_none()
            && i.heart_rate.is_none()
            && i.temp_tenths_c.is_none()
            && !i.red_flag_symptom =>
        {
            Err(E::NoMeasurements)
        }
        _ => Ok(()),
    }
}

/// Deterministically classifies patient triage acuity from recorded vitals and red flags.
pub const fn classify_triage(
    input: &TriageVitalsInput,
) -> Result<TriageAssessment, TriageInputError> {
    if let Err(err) = validate_triage_input(input) {
        return Err(err);
    }
    let (acuity, reason, escalate_immediately) = if let Some(r) = red_triage_reason(input) {
        (TriageAcuity::RedImmediate, r, true)
    } else if let Some(r) = yellow_triage_reason(input) {
        (TriageAcuity::YellowUrgent, r, false)
    } else {
        (
            TriageAcuity::GreenRoutine,
            "recorded vitals within routine thresholds",
            false,
        )
    };
    Ok(TriageAssessment {
        acuity,
        reason,
        escalate_immediately,
    })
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
pub const fn evaluate_opd_lifecycle(i: &OpdLifecycleInput) -> OpdLifecycleDecision {
    use OpdLifecycleDecision as D;
    let diag = i.pending_lab_orders > 0 || i.pending_radiology_orders > 0;
    match i {
        _ if i.has_critical_lab_value => D::HardBlockedCriticalAlert,
        _ if !i.clinician_signed_off => D::AwaitingClinicianSignOff,
        _ if matches!(i.policy_mode, AutonomyMode::Off) => D::StayOpenManual,
        _ if i.normal_diagnostic_results_arrived && !diag => D::QueueZeroFeeReportReview,
        _ if diag => D::HoldForDiagnostics,
        _ if i.pending_pharmacy_orders > 0 => D::HoldForPharmacyDispense,
        _ if matches!(i.policy_mode, AutonomyMode::HandsFree) => D::AutoCloseEncounter,
        _ => D::DraftAutoClosePrompt,
    }
}
