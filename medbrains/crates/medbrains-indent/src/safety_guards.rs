//! Concurrency, bounds, and state-machine guards for indent issuing (`M7-2`)
//! and equipment condemnation transitions (`M7-3`).

use std::collections::{BTreeMap, HashMap};

use medbrains_core::{indent::IndentStatus, inventory::CondemnationStatus};
use medbrains_server_core::error::AppError;
use uuid::Uuid;

use crate::IssueItemInput;

/// Locked requisition item `(id, catalog_item_id, approved, issued)` and write plan.
pub(crate) type LockedItem = (Uuid, Option<Uuid>, i32, i32);
pub(crate) type DedMap = BTreeMap<Uuid, i32>;
pub(crate) type IssuePlan = (Vec<(Uuid, Option<Uuid>, i32)>, DedMap, &'static str);

/// Validate requisition status and requested issue quantities against locked items.
pub(crate) fn plan_issue(
    status: IndentStatus,
    inputs: &[IssueItemInput],
    items: &[LockedItem],
) -> Result<IssuePlan, AppError> {
    use IndentStatus::{Approved, PartiallyApproved, PartiallyIssued};
    if !matches!(status, Approved | PartiallyApproved | PartiallyIssued) {
        return Err(AppError::Conflict(format!("Cannot issue '{status:?}'")));
    }
    if inputs.is_empty() {
        return Err(AppError::BadRequest("At least one item required".into()));
    }
    let by_id: HashMap<_, _> = items.iter().map(|&(id, c, a, i)| (id, (c, a, i))).collect();
    let (mut planned, mut deductions) = (BTreeMap::new(), BTreeMap::new());
    for inp in inputs {
        let q = inp.quantity_issued;
        if q <= 0 || planned.contains_key(&inp.item_id) {
            return Err(AppError::BadRequest("Invalid or duplicate qty".into()));
        }
        let &(cid, approved, issued) = by_id.get(&inp.item_id).ok_or(AppError::NotFound)?;
        if i64::from(issued) + i64::from(q) > i64::from(approved) {
            return Err(AppError::Conflict("Over-issue exceeds approved qty".into()));
        }
        planned.insert(inp.item_id, (cid, q));
        if let Some(cid) = cid {
            let Some(sum) = deductions
                .get(&cid)
                .copied()
                .unwrap_or(0_i32)
                .checked_add(q)
            else {
                return Err(AppError::Conflict("Stock qty overflow".into()));
            };
            deductions.insert(cid, sum);
        }
    }
    let done = items.iter().all(|&(id, _, approved, issued)| {
        let d = planned.get(&id).map_or(0, |&(_, q)| q);
        i64::from(issued) + i64::from(d) >= i64::from(approved)
    });
    let lines = planned.into_iter().map(|(id, (c, q))| (id, c, q)).collect();
    let st = if done { "issued" } else { "partially_issued" };
    Ok((lines, deductions, st))
}

/// Verify locked `store_catalog` rows exist and cover every requested deduction.
pub(crate) fn check_stock(d: &DedMap, av: &HashMap<Uuid, i32>) -> Result<(), AppError> {
    for (&cid, &qty) in d {
        if av.get(&cid).copied().ok_or(AppError::NotFound)? < qty {
            return Err(AppError::Conflict(format!("Insufficient stock for {cid}")));
        }
    }
    Ok(())
}

/// Lock requisition, items, and catalog stock rows in deterministic order, then validate.
pub(crate) async fn lock_and_plan_issue(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tid: Uuid,
    req_id: Uuid,
    inputs: &[IssueItemInput],
) -> Result<IssuePlan, AppError> {
    let rq = sqlx::query_scalar::<_, IndentStatus>(
        "SELECT status FROM indent_requisitions \
         WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR UPDATE",
    );
    let row = rq.bind(req_id).bind(tid).fetch_optional(&mut **tx).await?;
    let status = row.ok_or(AppError::NotFound)?;
    let iq = sqlx::query_as::<_, LockedItem>(
        "SELECT id, catalog_item_id, quantity_approved, quantity_issued FROM indent_items \
         WHERE requisition_id = $1 AND tenant_id = $2 AND deleted_at IS NULL ORDER BY id FOR UPDATE",
    );
    let items = iq.bind(req_id).bind(tid).fetch_all(&mut **tx).await?;
    let plan = plan_issue(status, inputs, &items)?;
    if !plan.1.is_empty() {
        let cids: Vec<Uuid> = plan.1.keys().copied().collect();
        let sq = sqlx::query_as::<_, (Uuid, i32)>(
            "SELECT id, current_stock FROM store_catalog \
             WHERE id = ANY($1) AND tenant_id = $2 AND deleted_at IS NULL ORDER BY id FOR UPDATE",
        );
        let rows = sq.bind(&cids).bind(tid).fetch_all(&mut **tx).await?;
        check_stock(&plan.1, &rows.into_iter().collect())?;
    }
    Ok(plan)
}

/// Parse target status, enforce condemnation transitions and maker-checker separation.
pub(crate) fn check_condemnation(
    current: CondemnationStatus,
    raw_target: &str,
    initiated_by: Uuid,
    actor_id: Uuid,
) -> Result<(CondemnationStatus, bool), AppError> {
    use CondemnationStatus::{Approved, CommitteeReview, Condemned, Initiated, Rejected};
    let target = match raw_target {
        "initiated" => Initiated,
        "committee_review" => CommitteeReview,
        "approved" => Approved,
        "condemned" => Condemned,
        "rejected" => Rejected,
        _ => return Err(AppError::BadRequest("Invalid condemnation status".into())),
    };
    if !matches!(
        (current, target),
        (Initiated, CommitteeReview | Rejected)
            | (CommitteeReview, Approved | Rejected)
            | (Approved, Condemned)
    ) {
        return Err(AppError::Conflict("Invalid condemnation transition".into()));
    }
    if matches!(target, Approved | Condemned) && initiated_by == actor_id {
        return Err(AppError::ForbiddenReason("Cannot self-approve".into()));
    }
    Ok((target, current == Approved && target == Condemned))
}
