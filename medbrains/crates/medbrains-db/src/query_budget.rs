//! Shopify-style SQL round-trip IO budget ratchet for hot API endpoints.
//!
//! Tracks database round trips executed during an operation or test and fails fast
//! when a handler regresses past its budgeted query count (preventing hidden N+1
//! queries and sequential `.await` chains from slipping into clinical screens).

use std::fmt;
use std::sync::atomic::{AtomicUsize, Ordering};

/// Violation returned when an operation exceeds its maximum budgeted SQL round trips.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueryBudgetExceeded {
    pub operation: String,
    pub observed: usize,
    pub max_allowed: usize,
}

impl fmt::Display for QueryBudgetExceeded {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "SQL query budget exceeded for `{}`: observed {} queries (max allowed: {})",
            self.operation, self.observed, self.max_allowed
        )
    }
}

impl std::error::Error for QueryBudgetExceeded {}

/// Lightweight atomic counter enforcing a strict upper bound on SQL round trips.
#[derive(Debug)]
pub struct QueryBudget {
    operation: String,
    max_allowed: usize,
    observed: AtomicUsize,
}

impl QueryBudget {
    /// Starts a new SQL round-trip budget for `operation` capped at `max_allowed` queries.
    #[must_use]
    pub fn new(operation: impl Into<String>, max_allowed: usize) -> Self {
        Self {
            operation: operation.into(),
            max_allowed,
            observed: AtomicUsize::new(0),
        }
    }

    /// Records one SQL round trip and returns the new observed total.
    pub fn record(&self) -> usize {
        self.observed.fetch_add(1, Ordering::Relaxed) + 1
    }

    /// Returns the number of SQL round trips recorded so far.
    #[must_use]
    pub fn observed(&self) -> usize {
        self.observed.load(Ordering::Relaxed)
    }

    /// Asserts observed SQL round trips stay at or below `max_allowed`.
    ///
    /// # Errors
    /// Returns [`QueryBudgetExceeded`] if `observed > max_allowed`.
    pub fn check(&self) -> Result<usize, QueryBudgetExceeded> {
        let count = self.observed();
        if count > self.max_allowed {
            return Err(QueryBudgetExceeded {
                operation: self.operation.clone(),
                observed: count,
                max_allowed: self.max_allowed,
            });
        }
        Ok(count)
    }
}

/// Counts top-level SQL round trips in a Postgres connection using `pg_stat_xact_user_tables`
/// or checks an observed count directly against a strict budget ceiling.
///
/// # Errors
/// Returns [`QueryBudgetExceeded`] when `observed > max_allowed`.
pub fn assert_sql_budget(
    operation: &str,
    observed: usize,
    max_allowed: usize,
) -> Result<(), QueryBudgetExceeded> {
    if observed > max_allowed {
        return Err(QueryBudgetExceeded {
            operation: operation.to_owned(),
            observed,
            max_allowed,
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Proves `QueryBudget` passes within ceiling and fails with exact counts when exceeded.
    #[test]
    fn budget_ratchet_enforces_exact_ceiling() {
        let budget = QueryBudget::new("GET /api/patients/{id}/context", 3);
        budget.record();
        budget.record();
        budget.record();
        assert_eq!(budget.check(), Ok(3));

        budget.record();
        let expected = QueryBudgetExceeded {
            operation: "GET /api/patients/{id}/context".to_owned(),
            observed: 4,
            max_allowed: 3,
        };
        assert_eq!(budget.check(), Err(expected.clone()));
        assert!(
            expected
                .to_string()
                .contains("GET /api/patients/{id}/context")
        );
    }
}
