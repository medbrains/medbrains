#![cfg(test)]

use std::collections::{BTreeMap, HashMap};

use medbrains_core::{indent::IndentStatus, inventory::CondemnationStatus};
use medbrains_server_core::error::AppError;
use uuid::Uuid;

use crate::{IssueItemInput, safety_guards as g};

/// Map an [`AppError`] result to its HTTP status code.
const fn code<T>(res: &Result<T, AppError>) -> u16 {
    match res {
        Err(AppError::BadRequest(_)) => 400,
        Err(AppError::ForbiddenReason(_)) => 403,
        Err(AppError::NotFound) => 404,
        Err(AppError::Conflict(_)) => 409,
        _ => 0,
    }
}

#[test]
fn requisition_issue_guards() -> Result<(), AppError> {
    use IndentStatus::{
        Approved, Cancelled, Closed, Draft, Issued, PartiallyApproved, PartiallyIssued, Rejected,
        Submitted,
    };
    let mk = |item_id, quantity_issued| IssueItemInput {
        item_id,
        quantity_issued,
    };
    let [cat, i1, i2, i3] = [(); 4].map(|()| Uuid::new_v4());
    let rows = [
        (i1, Some(cat), 10, 4),
        (i2, Some(cat), 5, 0),
        (i3, None, 2, 0),
    ];
    let run = |st, req: &[IssueItemInput]| code(&g::plan_issue(st, req, &rows));

    for st in [Approved, PartiallyApproved, PartiallyIssued] {
        g::plan_issue(st, &[mk(i1, 1)], &rows)?;
    }
    for st in [Draft, Submitted, Rejected, Issued, Closed, Cancelled] {
        assert_eq!(run(st, &[mk(i1, 1)]), 409);
    }
    for (qty, exp) in [(0, 400), (-1, 400), (7, 409), (i32::MAX, 409)] {
        assert_eq!(run(Approved, &[mk(i1, qty)]), exp);
    }
    assert_eq!(run(Approved, &[]), 400);
    assert_eq!(run(Approved, &[mk(i1, 2), mk(i1, 2)]), 400);
    assert_eq!(run(Approved, &[mk(Uuid::new_v4(), 1)]), 404);
    let part = g::plan_issue(Approved, &[mk(i1, 6)], &rows)?;
    let full = g::plan_issue(Approved, &[mk(i1, 6), mk(i2, 5), mk(i3, 2)], &rows)?;
    assert_eq!((part.2, part.1.get(&cat)), ("partially_issued", Some(&6)));
    assert_eq!((full.2, full.1.get(&cat)), ("issued", Some(&11)));
    let ded = BTreeMap::from([(cat, 11)]);
    g::check_stock(&ded, &HashMap::from([(cat, 11)]))?;
    assert_eq!(
        code(&g::check_stock(&ded, &HashMap::from([(cat, 10)]))),
        409
    );
    assert_eq!(code(&g::check_stock(&ded, &HashMap::new())), 404);
    Ok(())
}

#[test]
fn condemnation_guards() -> Result<(), AppError> {
    use CondemnationStatus::{Approved, CommitteeReview, Condemned, Initiated, Rejected};
    let all = [Initiated, CommitteeReview, Approved, Condemned, Rejected];
    let raw = "initiated committee_review approved condemned rejected".split(' ');
    let (init, rev) = (Uuid::new_v4(), Uuid::new_v4());
    let tr = |f, t, u| g::check_condemnation(f, t, init, u);
    assert_eq!(code(&tr(Initiated, "disposed", rev)), 400);
    for f in all {
        for (t, lbl) in all.into_iter().zip(raw.clone()) {
            let ok = matches!(
                (f, t),
                (Initiated, CommitteeReview | Rejected)
                    | (CommitteeReview, Approved | Rejected)
                    | (Approved, Condemned)
            );
            if ok {
                assert_eq!(tr(f, lbl, rev)?, (t, f == Approved && t == Condemned));
            } else {
                assert_eq!(code(&tr(f, lbl, rev)), 409);
            }
        }
    }
    assert_eq!(code(&tr(CommitteeReview, "approved", init)), 403);
    assert_eq!(code(&tr(Approved, "condemned", init)), 403);
    assert_eq!(tr(Initiated, "committee_review", init)?.0, CommitteeReview);
    assert_eq!(tr(Initiated, "rejected", init)?, (Rejected, false));
    Ok(())
}
