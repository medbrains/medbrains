//! The areas whose brick this server was built without (the `lab` and `flow`
//! features, docs/decisions/2026-12-02-brick-cargo-features.md). The area keeps
//! its name and permissions, lists nothing and refuses every proposal, so a
//! change set can never edit rules no screen of this server reads.

use medbrains_core::permissions;
use serde_json::Value;
use uuid::Uuid;

use crate::adapter::{Adapter, Planned, Tx};
use crate::model::{KnowledgeImpactEntry, Op};

/// What a proposal in a missing area is told.
const NOT_BUILT: &str = "This server is built without the module these rules belong to";

/// A refusing adapter named `$name`, with the real one's kind and permissions.
macro_rules! area_off {
    ($name:ident, $kind:literal, $manage:expr) => {
        pub(crate) struct $name;

        impl Adapter for $name {
            const KIND: &'static str = $kind;
            const MANAGE: &'static [&'static str] = $manage;
            type Row = Value;
            type State = ();

            /// Every row is refused: the area is not built in.
            fn validate(_row: &Value) -> Result<(), String> {
                Err(NOT_BUILT.to_owned())
            }

            /// Unchanged; nothing is ever written.
            fn deactivated(row: &Value) -> Value {
                row.clone()
            }

            /// No live rows.
            async fn list(
                _tx: &mut Tx<'_>,
                _tenant: Uuid,
            ) -> Result<Vec<(Uuid, Value)>, sqlx::Error> {
                Ok(Vec::new())
            }

            /// No live row to change.
            async fn current(
                _tx: &mut Tx<'_>,
                _tenant: Uuid,
                _target: Option<Uuid>,
                _after: Option<&Value>,
            ) -> Result<Option<Value>, sqlx::Error> {
                Ok(None)
            }

            /// Unreachable past `validate`; refused again if it is reached.
            async fn write(
                _tx: &mut Tx<'_>,
                _tenant: Uuid,
                _op: Op,
                _target: Option<Uuid>,
                _after: Option<&Value>,
            ) -> Result<Uuid, sqlx::Error> {
                Err(sqlx::Error::Protocol(NOT_BUILT.to_owned()))
            }

            /// Nothing to observe.
            async fn observe(
                _tx: &mut Tx<'_>,
                _tenant: Uuid,
                _items: &[Planned<Value>],
            ) -> Result<(), sqlx::Error> {
                Ok(())
            }

            /// Nobody is affected.
            async fn impact(
                _tx: &mut Tx<'_>,
                _tenant: Uuid,
                _items: &[Planned<Value>],
                _before: (),
                _after: (),
            ) -> Result<Vec<KnowledgeImpactEntry>, sqlx::Error> {
                Ok(Vec::new())
            }
        }
    };
}

#[cfg(not(feature = "lab"))]
area_off!(
    CriticalValues,
    "critical_value_rules",
    &[
        permissions::lab::catalog::MANAGE,
        permissions::admin::settings::general::MANAGE
    ]
);

#[cfg(not(feature = "flow"))]
area_off!(
    FlowSwitches,
    "workflow_templates",
    &[permissions::flows::SWITCH]
);

/// No library flow is built in, so no code names one; the approval offices
/// then treat the item as clinical, the stricter path.
#[cfg(not(feature = "flow"))]
pub(crate) const fn clinical(_code: &str) -> Option<bool> {
    None
}
