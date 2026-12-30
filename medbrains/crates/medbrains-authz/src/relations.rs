//! Relation vocabulary — the closed set of relation kinds the engine
//! understands. Must match the subject relations declared in
//! `infra/spicedb/schema.zed` (enforced by `make check-relation-parity`).

use serde::{Deserialize, Serialize};

/// Relation kinds. Closed enum so both Postgres and SpiceDB agree on the exact
/// same relation vocabulary with lossless 1:1 mapping (#6043).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Relation {
    // Universal
    Owner,
    Editor,
    Viewer,
    // Clinical
    Consultant,
    AttendingPhysician,
    Phlebotomist,
    Nurse,
    // Workflow
    ReferredTo,
    FollowupAssignee,
    // Governance
    Approver,
    Auditor,
    // Financial
    BillingViewer,
    BillingEditor,
    // Derived / schema.zed subject relations (parity with SpiceDB)
    Attending,
    Creator,
    DeptMember,
    Doctor,
    GroupMember,
    OrderingProvider,
    PatientAttending,
    Prescriber,
    Runner,
    WardMember,
}

impl Relation {
    /// Complete list of all relation variants for exhaustive tests and `implied_by()`.
    pub const ALL: &'static [Self] = &[
        Self::Owner,
        Self::Editor,
        Self::Viewer,
        Self::Consultant,
        Self::AttendingPhysician,
        Self::Phlebotomist,
        Self::Nurse,
        Self::ReferredTo,
        Self::FollowupAssignee,
        Self::Approver,
        Self::Auditor,
        Self::BillingViewer,
        Self::BillingEditor,
        Self::Attending,
        Self::Creator,
        Self::DeptMember,
        Self::Doctor,
        Self::GroupMember,
        Self::OrderingProvider,
        Self::PatientAttending,
        Self::Prescriber,
        Self::Runner,
        Self::WardMember,
    ];

    /// Stable string code stored in the `relation_tuples.relation` column and
    /// written verbatim to SpiceDB (`infra/spicedb/schema.zed`).
    pub const fn as_code(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Editor => "editor",
            Self::Viewer => "viewer",
            Self::Consultant => "consultant",
            Self::AttendingPhysician => "attending_physician",
            Self::Phlebotomist => "phlebotomist",
            Self::Nurse => "nurse",
            Self::ReferredTo => "referred_to",
            Self::FollowupAssignee => "followup_assignee",
            Self::Approver => "approver",
            Self::Auditor => "auditor",
            Self::BillingViewer => "billing_viewer",
            Self::BillingEditor => "billing_editor",
            Self::Attending => "attending",
            Self::Creator => "creator",
            Self::DeptMember => "dept_member",
            Self::Doctor => "doctor",
            Self::GroupMember => "group_member",
            Self::OrderingProvider => "ordering_provider",
            Self::PatientAttending => "patient_attending",
            Self::Prescriber => "prescriber",
            Self::Runner => "runner",
            Self::WardMember => "ward_member",
        }
    }

    /// Parse from the DB column value. Returns None on unknown codes — the
    /// engine logs and skips rather than panicking.
    pub fn from_code(s: &str) -> Option<Self> {
        Some(match s {
            "owner" => Self::Owner,
            "editor" => Self::Editor,
            "viewer" => Self::Viewer,
            "consultant" => Self::Consultant,
            "attending_physician" => Self::AttendingPhysician,
            "phlebotomist" => Self::Phlebotomist,
            "nurse" => Self::Nurse,
            "referred_to" => Self::ReferredTo,
            "followup_assignee" => Self::FollowupAssignee,
            "approver" => Self::Approver,
            "auditor" => Self::Auditor,
            "billing_viewer" => Self::BillingViewer,
            "billing_editor" => Self::BillingEditor,
            "attending" => Self::Attending,
            "creator" => Self::Creator,
            "dept_member" => Self::DeptMember,
            "doctor" => Self::Doctor,
            "group_member" => Self::GroupMember,
            "ordering_provider" => Self::OrderingProvider,
            "patient_attending" => Self::PatientAttending,
            "prescriber" => Self::Prescriber,
            "runner" => Self::Runner,
            "ward_member" => Self::WardMember,
            _ => return None,
        })
    }

    /// Implication edges matching `infra/spicedb/schema.zed` permission lines so
    /// Postgres fallback answers agree with SpiceDB.
    pub const fn implies(self) -> &'static [Self] {
        match self {
            Self::Owner => &[Self::Owner, Self::Editor, Self::Viewer],
            Self::Editor => &[Self::Editor, Self::Viewer],
            Self::AttendingPhysician => &[Self::AttendingPhysician, Self::Editor, Self::Viewer],
            Self::Attending => &[Self::Attending, Self::Editor, Self::Viewer],
            Self::Creator => &[Self::Creator, Self::Editor, Self::Viewer],
            Self::OrderingProvider => &[Self::OrderingProvider, Self::Editor, Self::Viewer],
            Self::Prescriber => &[Self::Prescriber, Self::Editor, Self::Viewer],
            Self::Consultant => &[Self::Consultant, Self::Viewer],
            Self::DeptMember => &[Self::DeptMember, Self::Viewer],
            Self::Doctor => &[Self::Doctor, Self::Viewer],
            Self::GroupMember => &[Self::GroupMember, Self::Viewer],
            Self::PatientAttending => &[Self::PatientAttending, Self::Viewer],
            Self::Runner => &[Self::Runner, Self::Viewer],
            Self::WardMember => &[Self::WardMember, Self::Viewer],
            Self::BillingEditor => &[
                Self::BillingEditor,
                Self::BillingViewer,
                Self::Editor,
                Self::Viewer,
            ],
            Self::BillingViewer => &[Self::BillingViewer, Self::Viewer],
            Self::Phlebotomist => &[Self::Phlebotomist, Self::Viewer],
            Self::Nurse => &[Self::Nurse, Self::Viewer],
            Self::ReferredTo => &[Self::ReferredTo, Self::Viewer],
            Self::FollowupAssignee => &[Self::FollowupAssignee, Self::Viewer],
            Self::Approver => &[Self::Approver, Self::Editor, Self::Viewer],
            Self::Auditor => &[Self::Auditor, Self::Viewer],
            Self::Viewer => &[Self::Viewer],
        }
    }

    /// Inverse of `implies()`: relations whose holders also satisfy `self`.
    pub fn implied_by(self) -> Vec<Self> {
        Self::ALL
            .iter()
            .copied()
            .filter(|r| r.implies().contains(&self))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every relation code round-trips cleanly through `as_code` and `from_code`.
    #[test]
    fn round_trip_codes() {
        for &r in Relation::ALL {
            assert_eq!(Relation::from_code(r.as_code()), Some(r));
        }
    }

    /// `Owner`, `Attending`, `DeptMember`, and `GroupMember` satisfy `Viewer` as in `schema.zed`.
    #[test]
    fn owner_and_derived_relations_imply_expected_access() {
        let owner = Relation::Owner.implies();
        assert!(owner.contains(&Relation::Editor));
        assert!(owner.contains(&Relation::Viewer));

        assert!(Relation::Attending.implies().contains(&Relation::Editor));
        assert!(Relation::DeptMember.implies().contains(&Relation::Viewer));
        assert!(!Relation::DeptMember.implies().contains(&Relation::Editor));
        assert!(Relation::GroupMember.implies().contains(&Relation::Viewer));
        assert!(!Relation::WardMember.implies().contains(&Relation::Editor));
    }
}
