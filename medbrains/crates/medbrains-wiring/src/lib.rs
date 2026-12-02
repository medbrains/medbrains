//! The hooks that join bricks which must not depend on each other. A brick
//! exposes an `install_*` function; this crate fills it with another brick's
//! code, so neither brick builds the other and the server shell stays thin
//! (docs/decisions/2026-12-01-brick-wiring-crate.md). The LLM layer's
//! Anthropic sign-in is installed the same way, so only the server builds the
//! AWS SDK behind it.

mod anthropic_sign_in;
#[cfg(feature = "camp")]
mod camp_dispense_gate;
#[cfg(feature = "ipd")]
mod discharge_order;
mod document_sources;
#[cfg(feature = "billing")]
mod invoice_paid_hook;
mod order_departments;
#[cfg(feature = "billing")]
mod pharmacy_refund_ports;
#[cfg(feature = "research")]
mod research_export;
mod rx_policy_lookup;

/// Installs every cross-brick hook whose bricks are built in.
///
/// One cargo feature per brick (docs/decisions/2026-12-02-brick-cargo-features.md).
/// The server calls it once while it builds the router, before any request can
/// reach a hooked path; a hook left empty answers that its module is not installed.
pub fn install_all() {
    medbrains_server_services::llm::anthropic::install_sign_in(anthropic_sign_in::sign_in);
    medbrains_opd::rx_policy::install_policy_lookup(rx_policy_lookup::lookup);
    #[cfg(feature = "billing")]
    medbrains_payment_gateway::settle::install_on_invoice_paid(
        invoice_paid_hook::release_paid_deliveries,
    );
    #[cfg(feature = "ipd")]
    medbrains_ipd_post_discharge::discharge_meds::install_order_raiser(discharge_order::raise);
    #[cfg(feature = "camp")]
    medbrains_camp::pharmacy_sync::install_dispense_gate(camp_dispense_gate::gate);
    #[cfg(feature = "billing")]
    medbrains_pharmacy::storefront::refunds::install_refund_ports(pharmacy_refund_ports::PORTS);
    medbrains_order_basket::departments::install(order_departments::all());
    medbrains_documents_render::sources::install_sources(&document_sources::SOURCES);
    #[cfg(feature = "research")]
    medbrains_ai::research_tool::install_export_preparer(research_export::prepare);
}
