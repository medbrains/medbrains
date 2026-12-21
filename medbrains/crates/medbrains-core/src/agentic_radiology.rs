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

/// Returns standard grayscale Window/Level presets for a DICOM modality (bounded, static slice).
#[must_use]
pub const fn dicom_window_presets(modality: DicomModality) -> &'static [DicomWindowPreset] {
    match modality {
        DicomModality::Ct => &[
            DicomWindowPreset {
                code: "brain",
                label: "CT Brain",
                width: 80,
                level: 40,
            },
            DicomWindowPreset {
                code: "subdural",
                label: "CT Subdural",
                width: 200,
                level: 80,
            },
            DicomWindowPreset {
                code: "stroke",
                label: "CT Stroke",
                width: 40,
                level: 40,
            },
            DicomWindowPreset {
                code: "lung",
                label: "CT Lung",
                width: 1500,
                level: -600,
            },
            DicomWindowPreset {
                code: "mediastinum",
                label: "CT Chest/Med",
                width: 350,
                level: 50,
            },
            DicomWindowPreset {
                code: "bone",
                label: "CT Bone",
                width: 2000,
                level: 500,
            },
            DicomWindowPreset {
                code: "abdomen",
                label: "CT Abdomen",
                width: 400,
                level: 40,
            },
            DicomWindowPreset {
                code: "liver",
                label: "CT Liver",
                width: 150,
                level: 30,
            },
        ],
        DicomModality::Cr | DicomModality::Dx => &[
            DicomWindowPreset {
                code: "chest",
                label: "Chest X-Ray",
                width: 4096,
                level: 2048,
            },
            DicomWindowPreset {
                code: "bone_xr",
                label: "Bone Detail",
                width: 2500,
                level: 1800,
            },
        ],
        DicomModality::Mr => &[
            DicomWindowPreset {
                code: "mr_std",
                label: "MR Standard",
                width: 1200,
                level: 600,
            },
            DicomWindowPreset {
                code: "mr_high",
                label: "MR High Contrast",
                width: 600,
                level: 300,
            },
        ],
        DicomModality::Us => &[DicomWindowPreset {
            code: "us_bmode",
            label: "B-Mode Grayscale",
            width: 255,
            level: 128,
        }],
        DicomModality::Mg => &[DicomWindowPreset {
            code: "mg_std",
            label: "Mammography",
            width: 4096,
            level: 2048,
        }],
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
