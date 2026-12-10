//! Permission grant table for the built-in `insurance_officer` role.

use crate::permissions;

/// Permissions granted to the built-in `insurance_officer` role.
pub(super) const INSURANCE_OFFICER_PERMISSIONS: &[&str] = &[
    permissions::branding::VIEW,
    permissions::flows::VIEW,
    permissions::admin::settings::READ,
    permissions::dashboard::VIEW,
    permissions::notes::USE,
    permissions::insurance::verification::LIST,
    permissions::insurance::verification::CREATE,
    permissions::insurance::prior_auth::LIST,
    permissions::insurance::prior_auth::CREATE,
    permissions::insurance::prior_auth::UPDATE,
    permissions::insurance::prior_auth::SUBMIT,
    permissions::insurance::enhancement::VIEW,
    permissions::insurance::enhancement::REQUEST,
    permissions::insurance::preauth_missing::DISMISS,
    permissions::insurance::room_eligibility::VIEW,
    permissions::insurance::room_eligibility::RESOLVE,
    permissions::insurance::room_eligibility::CONFIGURE,
    permissions::insurance::appeals::LIST,
    permissions::insurance::appeals::CREATE,
    permissions::insurance::dashboard::VIEW,
    permissions::insurance::nhcx::SUBMIT,
    permissions::insurance::nhcx::VIEW,
    permissions::insurance::nhcx::RESPOND,
    permissions::insurance::nhcx::CANCEL,
    permissions::insurance::nhcx::PAYMENTS,
    permissions::patients::VIEW,
    permissions::patients::group_identity::VIEW,
    permissions::ipd::admissions::VIEW,
    permissions::billing::invoices::VIEW,
    permissions::billing::corporate::LIST,
    permissions::lab::reports::VIEW,
];
