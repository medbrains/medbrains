//! Verifiable step-by-step SOP checklist engine for hospital onboarding & go-live (CP-1b).

use std::collections::{HashMap, HashSet, VecDeque};

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::intake::{DeploymentSubstrate, SetupBlueprint};

/// Errors returned while validating or transitioning an SOP checklist.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum SopError {
    #[error("unknown SOP step: {0}")]
    UnknownStep(String),
    #[error("prerequisite step `{0}` is not complete")]
    PrerequisiteIncomplete(String),
    #[error("waiver requires non-empty approver and reason")]
    WaiverReasonRequired,
    #[error("verification requires non-empty actor and evidence")]
    ActorRequired,
    #[error("cannot reopen step while dependent `{0}` is complete")]
    DependentCompleted(String),
    #[error("invalid SOP dependency graph: {0}")]
    InvalidGraph(String),
}

/// Ordered onboarding phase grouping setup SOP steps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[rustfmt::skip]
pub enum SopPhase { Infrastructure, IdentityAndAccess, FacilityMasters, Regulatory, Integrations, TrainingAndCutover }

/// Role accountable for completing or signing off an SOP step.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[rustfmt::skip]
pub enum OwnerRole { PlatformEngineer, HospitalItAdmin, MedicalSuperintendent, DepartmentLead }

/// How an SOP step's completion is proved.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[rustfmt::skip]
pub enum VerificationMode { AutomatedCheck, EvidenceUpload, DualSignOff }

/// Current execution status of one SOP step.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum StepStatus {
    Pending,
    InProgress,
    Blocked { reason: String },
    Verified { by: String, evidence: String },
    Waived { by: String, reason: String },
}

impl StepStatus {
    /// True when the step is closed (`Verified` or `Waived`).
    #[must_use]
    pub const fn is_complete(&self) -> bool {
        matches!(self, Self::Verified { .. } | Self::Waived { .. })
    }
}

/// One executable, verifiable step inside a hospital setup SOP checklist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SopStep {
    pub id: String,
    pub phase: SopPhase,
    pub title: String,
    pub owner: OwnerRole,
    pub verification: VerificationMode,
    pub depends_on: Vec<String>,
    pub blocking_for_go_live: bool,
    pub status: StepStatus,
}

/// Summary of checklist progress and remaining go-live blockers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoLiveReadiness {
    pub total_steps: usize,
    pub completed_steps: usize,
    pub blocking_remaining: usize,
    pub ready_for_go_live: bool,
    pub next_actionable_ids: Vec<String>,
}

/// Complete ordered hospital setup SOP checklist with DAG-enforced transitions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SopChecklist {
    pub facility_name: String,
    pub steps: Vec<SopStep>,
}

/// Compact step descriptor: `(id, phase, title, owner, verification, depends_on)`.
type StepSpec<'a> = (
    &'a str,
    SopPhase,
    &'a str,
    OwnerRole,
    VerificationMode,
    &'a [&'a str],
);

/// Appends one pending blocking [`SopStep`] from a compact [`StepSpec`].
fn add(out: &mut Vec<SopStep>, (id, phase, title, owner, verification, deps): StepSpec<'_>) {
    out.push(SopStep {
        id: id.to_owned(),
        phase,
        title: title.to_owned(),
        owner,
        verification,
        depends_on: deps.iter().map(|d| (*d).to_owned()).collect(),
        blocking_for_go_live: true,
        status: StepStatus::Pending,
    });
}

/// Appends conditional SOP steps driven by substrate, bricks, and compliance tracks.
#[rustfmt::skip]
fn push_conditional_steps(s: &mut Vec<SopStep>, bp: &SetupBlueprint) {
    use OwnerRole::{DepartmentLead as L, HospitalItAdmin as I, MedicalSuperintendent as M};
    use SopPhase::{FacilityMasters as Fm, Infrastructure as In, Integrations as Ig, Regulatory as Rg};
    use VerificationMode::{AutomatedCheck as A, DualSignOff as D, EvidenceUpload as E};
    let has = |id: &str| bp.bricks.iter().any(|b| b == id);
    if bp.substrate == DeploymentSubstrate::SovereignAirGap {
        add(s, ("infra.airgap_keys", In, "Verify offline PQ keys & lease", I, D, &["infra.provision"]));
    }
    if has("ipd") || has("ot") {
        add(s, ("masters.wards_ot", Fm, "Configure wards, ICU & OT pins", L, E, &["masters.facility"]));
    }
    if !bp.compliance_tracks.is_empty() {
        add(s, ("reg.statutory_registers", Rg, "Verify statutory registers", M, D, &["masters.facility"]));
    }
    if has("lab") || has("radiology") || has("pharmacy") {
        add(s, ("int.clinical_devices", Ig, "Verify scanners & PACS/LIS", I, A, &["masters.facility"]));
    }
}

/// Generates a tailored, DAG-validated setup SOP checklist from a [`SetupBlueprint`].
///
/// # Errors
/// Returns [`SopError::InvalidGraph`] if an internal template invariant is violated.
#[rustfmt::skip]
pub fn generate_setup_checklist(bp: &SetupBlueprint) -> Result<SopChecklist, SopError> {
    use OwnerRole::{DepartmentLead as L, HospitalItAdmin as I, MedicalSuperintendent as M, PlatformEngineer as P};
    use SopPhase::{FacilityMasters as Fm, IdentityAndAccess as Ia, Infrastructure as In, TrainingAndCutover as Cut};
    use VerificationMode::{AutomatedCheck as A, DualSignOff as D, EvidenceUpload as E};
    let mut s = Vec::with_capacity(8);
    add(&mut s, ("infra.provision", In, "Provision OS hosts & backups", P, A, &[]));
    add(&mut s, ("iam.kanidm_it_gate", Ia, "Enroll IT admin & PIN", I, D, &["infra.provision"]));
    add(&mut s, ("masters.facility", Fm, "Load departments & sequences", L, E, &["iam.kanidm_it_gate"]));
    push_conditional_steps(&mut s, bp);
    let deps: Vec<String> = s.iter().map(|x| x.id.clone()).collect();
    let refs: Vec<&str> = deps.iter().map(String::as_str).collect();
    add(&mut s, ("cutover.go_live_signoff", Cut, "Dry run & go-live sign-off", M, D, &refs));
    let cl = SopChecklist { facility_name: bp.facility_name.clone(), steps: s };
    cl.validate_dag()?;
    Ok(cl)
}

impl SopChecklist {
    /// Validates via Kahn's BFS topological sort that all prerequisites exist and form a DAG.
    ///
    /// # Errors
    /// Returns [`SopError::InvalidGraph`] on duplicate ids, missing dependencies, or cycles.
    pub fn validate_dag(&self) -> Result<(), SopError> {
        let mut indeg: HashMap<&str, usize> = HashMap::with_capacity(self.steps.len());
        let mut adj: HashMap<&str, Vec<&str>> = HashMap::with_capacity(self.steps.len());
        for s in &self.steps {
            if indeg.insert(s.id.as_str(), 0).is_some() {
                return Err(SopError::InvalidGraph(format!("duplicate id `{}`", s.id)));
            }
        }
        for s in &self.steps {
            for dep in &s.depends_on {
                if !indeg.contains_key(dep.as_str()) {
                    return Err(SopError::InvalidGraph(format!("missing prereq `{dep}`")));
                }
                adj.entry(dep.as_str()).or_default().push(s.id.as_str());
                if let Some(d) = indeg.get_mut(s.id.as_str()) {
                    *d = d.saturating_add(1);
                }
            }
        }
        let mut q: VecDeque<&str> = indeg
            .iter()
            .filter_map(|(&id, &d)| (d == 0).then_some(id))
            .collect();
        let mut visited = 0usize;
        while let Some(u) = q.pop_front() {
            visited = visited.saturating_add(1);
            for &v in adj.get(u).into_iter().flatten() {
                if let Some(d) = indeg.get_mut(v) {
                    *d = d.saturating_sub(1);
                    if *d == 0 {
                        q.push_back(v);
                    }
                }
            }
        }
        if visited != self.steps.len() {
            return Err(SopError::InvalidGraph("cycle detected".to_owned()));
        }
        Ok(())
    }

    /// Transitions `step_id` to `new_status`, enforcing prerequisites and audit fields.
    ///
    /// # Errors
    /// Returns [`SopError`] if the step is unknown, prerequisites are incomplete, or inputs invalid.
    pub fn transition(&mut self, step_id: &str, new_status: StepStatus) -> Result<(), SopError> {
        match &new_status {
            StepStatus::Verified { by, evidence }
                if by.trim().is_empty() || evidence.trim().is_empty() =>
            {
                return Err(SopError::ActorRequired);
            }
            StepStatus::Waived { by, reason }
                if by.trim().is_empty() || reason.trim().is_empty() =>
            {
                return Err(SopError::WaiverReasonRequired);
            }
            _ => {}
        }
        let done: HashSet<&str> = self
            .steps
            .iter()
            .filter(|s| s.status.is_complete())
            .map(|s| s.id.as_str())
            .collect();
        let idx = self
            .steps
            .iter()
            .position(|s| s.id == step_id)
            .ok_or_else(|| SopError::UnknownStep(step_id.to_owned()))?;
        if new_status.is_complete() {
            if let Some(dep) = self.steps[idx]
                .depends_on
                .iter()
                .find(|d| !done.contains(d.as_str()))
            {
                return Err(SopError::PrerequisiteIncomplete(dep.clone()));
            }
        } else if self.steps[idx].status.is_complete()
            && let Some(child) = self
                .steps
                .iter()
                .find(|s| s.status.is_complete() && s.depends_on.iter().any(|d| d == step_id))
        {
            return Err(SopError::DependentCompleted(child.id.clone()));
        }
        self.steps[idx].status = new_status;
        Ok(())
    }

    /// Computes go-live readiness metrics and currently actionable (unblocked) step ids.
    #[must_use]
    pub fn readiness(&self) -> GoLiveReadiness {
        let done: HashSet<&str> = self
            .steps
            .iter()
            .filter(|s| s.status.is_complete())
            .map(|s| s.id.as_str())
            .collect();
        let blocking = self
            .steps
            .iter()
            .filter(|s| s.blocking_for_go_live && !s.status.is_complete())
            .count();
        let next = self
            .steps
            .iter()
            .filter(|s| {
                !s.status.is_complete() && s.depends_on.iter().all(|d| done.contains(d.as_str()))
            })
            .map(|s| s.id.clone())
            .collect();
        GoLiveReadiness {
            total_steps: self.steps.len(),
            completed_steps: done.len(),
            blocking_remaining: blocking,
            ready_for_go_live: blocking == 0,
            next_actionable_ids: next,
        }
    }
}
