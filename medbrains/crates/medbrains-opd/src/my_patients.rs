//! "My patients" in the OPD queue: the visits assigned to a doctor and, with
//! `include_unassigned`, the visits assigned to nobody. At the first hospital
//! one desk account registered everyone without a consultant, so a doctor's
//! own list was empty (owner decision 2026-12-02).

use uuid::Uuid;

use crate::ListQueueQuery;
use crate::record_access::RecordAccess;

/// The `WHERE` predicate for a doctor bound at `$bind_idx`. It only narrows the
/// queue: an unassigned row is in the unfiltered read too, under the same tenant
/// transaction and per-row access check (`record_access::withhold_queue`).
pub(crate) fn doctor_condition(params: &ListQueueQuery, bind_idx: usize) -> String {
    if params.include_unassigned == Some(true) {
        format!("(q.doctor_id = ${bind_idx} OR q.doctor_id IS NULL)")
    } else {
        format!("q.doctor_id = ${bind_idx}")
    }
}

/// Whether a row stays in the read once its access is known. With `include_unassigned`
/// an unassigned visit outside the caller's care is dropped, so "My patients" holds no
/// visit the doctor could not open; one the check could not answer stays, marked, since
/// an outage must never read as an empty list.
pub(crate) fn keeps_row(
    params: &ListQueueQuery,
    doctor_id: Option<Uuid>,
    access: RecordAccess,
) -> bool {
    params.include_unassigned != Some(true)
        || doctor_id.is_some()
        || access != RecordAccess::Withheld
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drops_only_unassigned_rows_outside_care_and_only_when_asked() {
        let asked = ListQueueQuery {
            include_unassigned: Some(true),
            ..Default::default()
        };
        let doctor = Some(Uuid::nil());
        assert!(!keeps_row(&asked, None, RecordAccess::Withheld));
        assert!(keeps_row(&asked, None, RecordAccess::Unknown));
        assert!(keeps_row(&asked, None, RecordAccess::Allowed));
        assert!(keeps_row(&asked, doctor, RecordAccess::Withheld));
        assert!(keeps_row(
            &ListQueueQuery::default(),
            None,
            RecordAccess::Withheld
        ));
    }
}
