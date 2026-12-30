//! Pure deterministic DICOM Window/Level presets and Radiology report release safety guard.
//!
//! Enforces three immovable clinical/statutory gates before any diagnostic imaging report can
//! be finalized or dispatched:
//! 1. Statutory imaging form compliance (e.g., obstetric ultrasound declaration & prohibited
//!    disclosure check) via [`StatutoryHardLock::StatutoryDiagnosticForm`].
//! 2. Critical imaging finding clinician read-back lock (pneumothorax, intracranial bleed,
//!    dissection, pulmonary embolism, ectopic pregnancy, free air).
//! 3. Radiologist sign-off gate for all studies and elevated RADS categories (`4..=6`).

use serde::{Deserialize, Serialize};

use crate::agentic::{AutonomyMode, StatutoryHardLock};

/// Imaging modality code matching DICOM tag `(0008,0060)`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum DicomModality {
    Ct,
    Cr,
    Dx,
    Mr,
    Us,
    Mg,
}

/// Standard grayscale Window Width / Window Level preset for a DICOM viewer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct DicomWindowPreset {
    pub code: &'static str,
    pub label: &'static str,
    pub width: i32,
    pub level: i32,
}

impl DicomWindowPreset {
    /// Constructs a static DICOM Window/Level preset.
    #[must_use]
    pub const fn new(code: &'static str, label: &'static str, width: i32, level: i32) -> Self {
        Self {
            code,
            label,
            width,
            level,
        }
    }
}

const CT_PRESETS: &[DicomWindowPreset] = &[
    DicomWindowPreset::new("brain", "CT Brain", 80, 40),
    DicomWindowPreset::new("subdural", "CT Subdural", 200, 80),
    DicomWindowPreset::new("stroke", "CT Stroke", 40, 40),
    DicomWindowPreset::new("lung", "CT Lung", 1500, -600),
    DicomWindowPreset::new("mediastinum", "CT Chest/Med", 350, 50),
    DicomWindowPreset::new("bone", "CT Bone", 2000, 500),
    DicomWindowPreset::new("abdomen", "CT Abdomen", 400, 40),
    DicomWindowPreset::new("liver", "CT Liver", 150, 30),
];

const XR_PRESETS: &[DicomWindowPreset] = &[
    DicomWindowPreset::new("chest", "Chest X-Ray", 4096, 2048),
    DicomWindowPreset::new("bone_xr", "Bone Detail", 2500, 1800),
];

const MR_PRESETS: &[DicomWindowPreset] = &[
    DicomWindowPreset::new("mr_std", "MR Standard", 1200, 600),
    DicomWindowPreset::new("mr_high", "MR High Contrast", 600, 300),
];

const US_PRESETS: &[DicomWindowPreset] = &[DicomWindowPreset::new(
    "us_bmode",
    "B-Mode Grayscale",
    255,
    128,
)];

const MG_PRESETS: &[DicomWindowPreset] =
    &[DicomWindowPreset::new("mg_std", "Mammography", 4096, 2048)];

/// Returns standard grayscale Window/Level presets for a DICOM modality (bounded, static slice).
#[must_use]
pub const fn dicom_window_presets(modality: DicomModality) -> &'static [DicomWindowPreset] {
    match modality {
        DicomModality::Ct => CT_PRESETS,
        DicomModality::Cr | DicomModality::Dx => XR_PRESETS,
        DicomModality::Mr => MR_PRESETS,
        DicomModality::Us => US_PRESETS,
        DicomModality::Mg => MG_PRESETS,
    }
}

/// Structured safety snapshot evaluated before finalizing or dispatching a radiology study.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RadiologyReleaseInput {
    pub modality: DicomModality,
    pub requires_statutory_form: bool,
    pub statutory_form_signed: bool,
    pub prohibited_disclosure_detected: bool,
    pub has_critical_finding: bool,
    pub critical_readback_recorded: bool,
    pub rads_category: Option<u8>,
    pub radiologist_signed: bool,
    pub image_qc_passed: bool,
}

/// Deterministic release decision emitted by [`evaluate_radiology_release`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RadiologyReleaseDecision {
    HardBlockedStatutoryForm,
    HardBlockedCriticalFinding,
    HoldForImageQc,
    HoldForRadiologistSignOff,
    HoldForElevatedRadsReview,
    AutoDispatchNormal,
    DraftDispatchForConfirmation,
    StayManual,
}

/// Result envelope pairing the decision with any immovable [`StatutoryHardLock`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RadiologyReleaseEvaluation {
    pub decision: RadiologyReleaseDecision,
    pub statutory_lock: Option<StatutoryHardLock>,
    pub allows_auto_dispatch: bool,
}

/// Maps a safe, signed, QC-passed non-critical study into an autonomy-mode dispatch outcome.
const fn decide_clean_dispatch(mode: AutonomyMode) -> RadiologyReleaseEvaluation {
    match mode {
        AutonomyMode::HandsFree => RadiologyReleaseEvaluation {
            decision: RadiologyReleaseDecision::AutoDispatchNormal,
            statutory_lock: None,
            allows_auto_dispatch: true,
        },
        AutonomyMode::DraftAndConfirm => RadiologyReleaseEvaluation {
            decision: RadiologyReleaseDecision::DraftDispatchForConfirmation,
            statutory_lock: None,
            allows_auto_dispatch: false,
        },
        AutonomyMode::Off => RadiologyReleaseEvaluation {
            decision: RadiologyReleaseDecision::StayManual,
            statutory_lock: None,
            allows_auto_dispatch: false,
        },
    }
}

/// Evaluates whether a radiology report may be released or auto-dispatched under `mode`.
#[must_use]
pub const fn evaluate_radiology_release(
    input: RadiologyReleaseInput,
    mode: AutonomyMode,
) -> RadiologyReleaseEvaluation {
    if input.prohibited_disclosure_detected
        || (input.requires_statutory_form && !input.statutory_form_signed)
    {
        return RadiologyReleaseEvaluation {
            decision: RadiologyReleaseDecision::HardBlockedStatutoryForm,
            statutory_lock: Some(StatutoryHardLock::StatutoryDiagnosticForm),
            allows_auto_dispatch: false,
        };
    }
    if input.has_critical_finding && !input.critical_readback_recorded {
        return RadiologyReleaseEvaluation {
            decision: RadiologyReleaseDecision::HardBlockedCriticalFinding,
            statutory_lock: Some(StatutoryHardLock::CriticalLabValue),
            allows_auto_dispatch: false,
        };
    }
    if !input.image_qc_passed {
        return RadiologyReleaseEvaluation {
            decision: RadiologyReleaseDecision::HoldForImageQc,
            statutory_lock: None,
            allows_auto_dispatch: false,
        };
    }
    if !input.radiologist_signed {
        return RadiologyReleaseEvaluation {
            decision: RadiologyReleaseDecision::HoldForRadiologistSignOff,
            statutory_lock: Some(StatutoryHardLock::ClinicalSignOff),
            allows_auto_dispatch: false,
        };
    }
    if let Some(cat) = input.rads_category
        && cat >= 4
    {
        return RadiologyReleaseEvaluation {
            decision: RadiologyReleaseDecision::HoldForElevatedRadsReview,
            statutory_lock: Some(StatutoryHardLock::ClinicalSignOff),
            allows_auto_dispatch: false,
        };
    }
    decide_clean_dispatch(mode)
}
