//! Unit tests for clinical dead-letter alert routing (#6016 F1).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use medbrains_outbox::worker::dlq_alert::alert_plan_for_event;

#[test]
fn routes_haemovigilance_clinical_and_background_events() {
    for ev in [
        "blood.transfusion_reaction.reported",
        "blood_bank.transfusion_reaction_alert",
    ] {
        let p = alert_plan_for_event(ev).expect("haemovigilance plan");
        assert!(p.roles.contains(&"blood_bank_tech") && p.roles.contains(&"quality_officer"));
        assert_eq!(p.category, "blood_bank");
    }
    let c = alert_plan_for_event("pharmacy.ndps.movement.created").expect("clinical plan");
    assert!(c.roles.contains(&"quality_officer") && !c.roles.contains(&"blood_bank_tech"));
    assert!(alert_plan_for_event("sms.appointment_confirmation").is_none());
}
