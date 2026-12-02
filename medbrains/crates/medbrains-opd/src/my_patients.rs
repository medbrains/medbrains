//! "My patients" in the OPD queue: the visits assigned to a doctor and, with
//! `include_unassigned`, the visits assigned to nobody. At the first hospital
//! one desk account registered everyone without a consultant, so a doctor's
//! own list was empty (owner decision 2026-12-02).

use crate::ListQueueQuery;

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
