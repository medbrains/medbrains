#![cfg(test)]

use medbrains_core::permissions::ai::assistant::{QUERY, USE};
use medbrains_kernel::{ActorKind, Claims, Outcome};
use serde_json::json;
use uuid::Uuid;

use crate::mcp::{
    M1_TOOLS, McpPolicyError, PROTOCOL_VERSION, SERVER_NAME, ToolMode, authorize_mcp_session,
    authorize_tool_call, discovery_payload, initialize_payload, mcp_acting_agent,
    parse_optional_patient_id, permitted_tools, tool_result_payload, tool_schema,
};

/// Constructs test [`Claims`] with explicit tenant, role, and permission codes.
fn mk_claims(tenant_id: Uuid, role: &str, perms: &[&str]) -> Claims {
    Claims {
        sub: Uuid::new_v4(),
        tenant_id,
        role: role.to_owned(),
        permissions: perms.iter().map(|p| (*p).to_owned()).collect(),
        department_ids: Vec::new(),
        perm_version: 1,
        paired_device_id: None,
        act: None,
        exp: 4_102_444_800,
    }
}

/// Confirms handshake, discovery, and every M1 tool enforce PHI-redacted non-destructive posture.
#[test]
fn schema_handshake_and_tool_registry_invariants() {
    let init = initialize_payload();
    let instr = init["instructions"].as_str().unwrap_or("");
    assert_eq!(init["protocolVersion"], PROTOCOL_VERSION);
    assert_eq!(init["serverInfo"]["name"], SERVER_NAME);
    assert!(instr.contains("PHI-redacted"));
    let info = discovery_payload(&["aggregate"]);
    assert_eq!(info["phiRedacted"], true);
    assert_eq!(info["mode"], "read_and_draft_only");
    assert_eq!(M1_TOOLS.len(), 6);
    for d in M1_TOOLS {
        assert!(d.phi_redacted);
        let ro = d.mode == ToolMode::ReadOnly;
        assert!(ro || d.mode == ToolMode::DraftOnly);
        let s = tool_schema(d);
        assert_eq!(s["annotations"]["destructiveHint"], false);
        assert_eq!(s["annotations"]["readOnlyHint"], ro);
    }
}

/// Confirms session authz, `permitted_tools`, and `authorize_tool_call` preserve three-valued outcomes.
#[test]
fn three_valued_authz_and_tool_filtering() {
    let tid = Uuid::new_v4();
    let basic = mk_claims(tid, "doctor", &[USE]);
    let elevated = mk_claims(tid, "doctor", &[USE, QUERY]);
    let denied = mk_claims(tid, "doctor", &[]);
    let bypass = mk_claims(tid, "hospital_admin", &[]);
    let unknown = mk_claims(Uuid::nil(), "doctor", &[USE]);
    assert_eq!(authorize_mcp_session(&basic), Outcome::Allow);
    assert_eq!(authorize_mcp_session(&bypass), Outcome::Allow);
    assert_eq!(authorize_mcp_session(&denied), Outcome::Deny);
    assert_eq!(authorize_mcp_session(&unknown), Outcome::Unknown);
    let list_basic = permitted_tools(&basic).unwrap_or_default();
    assert_eq!(list_basic.len(), 5);
    assert!(list_basic.iter().all(|t| t["name"] != "query"));
    let list_elevated = permitted_tools(&elevated).unwrap_or_default();
    assert_eq!(list_elevated.len(), 6);
    assert!(list_elevated.iter().any(|t| t["name"] == "query"));
    assert_eq!(permitted_tools(&denied), Err(Outcome::Deny));
    assert_eq!(permitted_tools(&unknown), Err(Outcome::Unknown));
    let overview = authorize_tool_call(&basic, "get_patient_overview");
    assert_eq!(overview, Ok(Outcome::Allow));
    assert_eq!(authorize_tool_call(&basic, "query"), Ok(Outcome::Deny));
    assert_eq!(authorize_tool_call(&elevated, "query"), Ok(Outcome::Allow));
    assert_eq!(authorize_tool_call(&unknown, "query"), Ok(Outcome::Unknown));
    let missing = authorize_tool_call(&basic, "drop_tables");
    assert_eq!(
        missing,
        Err(McpPolicyError::UnknownTool("drop_tables".to_owned()))
    );
}

/// Confirms patient UUID validation avoids PHI echo and results carry AI/PHI provenance.
#[test]
fn validation_and_provenance_hold_invariants() {
    let valid = Uuid::new_v4();
    assert_eq!(parse_optional_patient_id(&json!({})), Ok(None));
    let good = json!({ "patient_id": valid.to_string() });
    assert_eq!(parse_optional_patient_id(&good), Ok(Some(valid)));
    let bad = parse_optional_patient_id(&json!({ "patient_id": "Asha-12345" }));
    assert_eq!(bad, Err(McpPolicyError::InvalidPatientId));
    for v in [
        json!({"patient_id": null}),
        json!({"patient_id": 42}),
        json!({"patient_id": "  "}),
    ] {
        assert_eq!(
            parse_optional_patient_id(&v),
            Err(McpPolicyError::InvalidPatientId)
        );
    }
    let msg = McpPolicyError::InvalidPatientId.to_string();
    assert!(!msg.contains("Asha"));
    let payload = tool_result_payload("redacted", false);
    assert_eq!(payload["_meta"]["aiGenerated"], true);
    assert_eq!(payload["_meta"]["phiRedacted"], true);
    let agent = mcp_acting_agent(valid);
    assert_eq!(agent.kind, ActorKind::AiAgent);
    assert_eq!(agent.agent, "mcp_server");
}
