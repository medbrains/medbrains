#![cfg(test)]
//! Edge-case tests for `settings_guard` and `authorization` boundary helpers.

use uuid::Uuid;

use crate::error::AppError;
use crate::middleware::auth::Claims;
use crate::middleware::authorization::{
    BYPASS_ROLES, is_owner_or_assigned, require_board_read, require_ownership,
};
use crate::settings_guard::{
    ADMIN_ONLY_CATEGORIES, OWN_ENDPOINT_CATEGORIES, is_own_endpoint_category,
    refuse_admin_only_category, refuse_own_endpoint_category,
};

/// Constructs synthetic `Claims` for authorization and settings-guard tests.
fn mk(role: &str, perms: &[&str]) -> Claims {
    Claims {
        sub: Uuid::new_v4(),
        tenant_id: Uuid::new_v4(),
        role: role.to_owned(),
        permissions: perms.iter().map(|p| (*p).to_owned()).collect(),
        department_ids: Vec::new(),
        perm_version: 1,
        paired_device_id: None,
        act: None,
        exp: 4_102_444_800,
    }
}
/// Every entry in `OWN_ENDPOINT_CATEGORIES` is detected and refused with `AppError::BadRequest`.
#[test]
fn every_own_endpoint_category_is_refused() {
    assert!(OWN_ENDPOINT_CATEGORIES.contains(&"hrms"));
    for c in OWN_ENDPOINT_CATEGORIES {
        let r = refuse_own_endpoint_category(c);
        assert!(is_own_endpoint_category(c));
        assert!(matches!(r, Err(AppError::BadRequest(ref m)) if m.contains(c)));
    }
}
/// Surrounding whitespace around an own-endpoint category never bypasses the guard.
#[test]
fn own_endpoint_category_trims_whitespace() {
    for (raw, name) in [("  hrms\t", "hrms"), ("\nopd_number ", "opd_number")] {
        let r = refuse_own_endpoint_category(raw);
        assert!(is_own_endpoint_category(raw));
        assert!(matches!(r, Err(AppError::BadRequest(ref m)) if m.contains(name)));
    }
}
/// Own-endpoint matching is exact and case-sensitive; blank or suffixed names pass.
#[test]
fn own_endpoint_category_is_case_sensitive() {
    for c in ["AI", "Email", "ai_extra", "payments_v2", "", "   "] {
        assert!(!is_own_endpoint_category(c) && refuse_own_endpoint_category(c).is_ok());
    }
}
/// Every bypass administrator role may write every category in `ADMIN_ONLY_CATEGORIES`.
#[test]
fn admin_only_category_allows_bypass_roles() {
    for role in BYPASS_ROLES {
        let c = mk(role, &[]);
        for cat in ADMIN_ONLY_CATEGORIES {
            assert!(refuse_admin_only_category(&c, cat).is_ok());
            assert!(refuse_admin_only_category(&c, &format!(" {cat}\t")).is_ok());
        }
    }
}
/// Non-bypass roles are refused `ADMIN_ONLY_CATEGORIES` even with general settings permission.
#[test]
fn admin_only_category_refuses_non_bypass_roles() {
    for role in ["doctor", "nurse", "billing_clerk", "settings_manager"] {
        let r = refuse_admin_only_category(&mk(role, &["admin.settings.general.manage"]), "auth");
        assert!(matches!(r, Err(AppError::ForbiddenReason(ref m)) if m.contains("auth")));
    }
}
/// Whitespace padding around `"auth"` cannot evade `refuse_admin_only_category`.
#[test]
fn admin_only_category_trims_whitespace_non_bypass() {
    let r = refuse_admin_only_category(&mk("receptionist", &[]), " \tauth\n ");
    assert!(matches!(r, Err(AppError::ForbiddenReason(ref m)) if m.contains("'auth'")));
}
/// Non-bypass roles may write ordinary categories and non-matching case variants.
#[test]
fn admin_only_category_allows_ordinary_categories() {
    let c = mk("nurse", &[]);
    for cat in ["units", "locale", "billing", "", "AUTH"] {
        assert!(refuse_admin_only_category(&c, cat).is_ok());
    }
}
/// `require_board_read` and ownership helpers enforce paired devices, identity, and bypass.
#[test]
fn board_read_and_ownership_enforce_identity() {
    let op = mk("nurse", &["admin.tv_displays.board"]);
    let mut disp = mk("tv_display", &["display.board.read"]);
    assert!(require_board_read(&op).is_ok() && require_board_read(&disp).is_err());
    disp.paired_device_id = Some(Uuid::new_v4());
    let (doc, oth, adm) = (mk("doctor", &[]), Uuid::new_v4(), mk("hospital_admin", &[]));
    assert!(require_board_read(&disp).is_ok());
    assert!(require_ownership(&doc, Some(doc.sub), None).is_ok());
    assert!(require_ownership(&doc, Some(oth), Some(doc.sub)).is_ok());
    assert!(require_ownership(&doc, Some(oth), None).is_err());
    assert!(is_owner_or_assigned(&adm, Some(oth), None));
}
