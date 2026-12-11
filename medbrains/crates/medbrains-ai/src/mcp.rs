//! HIS MCP server M1 foundation (`RFC-HOSPITAL-OS §8f M1`).
//!
//! Static M1 tool schema registry, three-valued kernel authorization
//! (`Allow`/`Deny`/`Unknown`), patient UUID validation, and AI/PHI provenance
//! helpers for the authenticated `/api/mcp` transport.

use std::fmt;

use medbrains_core::permissions::ai::assistant::{QUERY, USE};
use medbrains_kernel::authz::permission_outcome;
use medbrains_kernel::{ActingAgent, ActorKind, Claims, Outcome};
use serde_json::{Value, json};
use uuid::Uuid;

/// MCP Streamable HTTP protocol revision advertised by M1.
pub const PROTOCOL_VERSION: &str = "2025-03-26";
/// Stable server identifier advertised during MCP `initialize` and discovery.
pub const SERVER_NAME: &str = "medbrains-his-mcp";

/// Side-effect classification for an M1 MCP tool (no direct writes in M1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolMode {
    /// Pure read against RLS-scoped, PHI-redacted hospital data.
    ReadOnly,
    /// Non-persisted clinical proposal requiring clinician approval.
    DraftOnly,
}

/// Static capability descriptor for one registered HIS MCP M1 tool.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct McpToolDescriptor {
    pub name: &'static str,
    pub description: &'static str,
    pub mode: ToolMode,
    pub required_permission: Option<&'static str>,
    pub required_args: &'static [&'static str],
    pub phi_redacted: bool,
}

/// Validation failures raised before dispatching an MCP tool call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum McpPolicyError {
    /// Optional `patient_id` argument was present but not a valid UUID.
    InvalidPatientId,
    /// Requested tool name is not in the registered M1 catalog.
    UnknownTool(String),
}

impl fmt::Display for McpPolicyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidPatientId => f.write_str("patient_id must be a valid UUID"),
            Self::UnknownTool(name) => write!(f, "Unknown tool: {name}"),
        }
    }
}

impl std::error::Error for McpPolicyError {}

/// Builds a read-only, PHI-redacted M1 tool descriptor at compile time.
const fn ro(
    name: &'static str,
    description: &'static str,
    required_args: &'static [&'static str],
) -> McpToolDescriptor {
    McpToolDescriptor {
        name,
        description,
        mode: ToolMode::ReadOnly,
        required_permission: None,
        required_args,
        phi_redacted: true,
    }
}

/// Complete static registry of HIS MCP M1 tools (all PHI-redacted, read or draft-only).
pub const M1_TOOLS: &[McpToolDescriptor] = &[
    ro(
        "get_patient_overview",
        "Patient allergies, meds, problems, labs.",
        &["patient_id"],
    ),
    ro(
        "check_drug_safety",
        "Check drug allergies and interactions.",
        &["patient_id", "drug"],
    ),
    McpToolDescriptor {
        mode: ToolMode::DraftOnly,
        ..ro(
            "draft_prescription",
            "Draft prescription proposal; never saves.",
            &["patient_id", "drug"],
        )
    },
    ro(
        "aggregate",
        "Hospital operational and clinical counts.",
        &["metric"],
    ),
    ro(
        "list_apis",
        "Search read-only HIS GET API endpoints.",
        &["query"],
    ),
    McpToolDescriptor {
        required_permission: Some(QUERY),
        ..ro(
            "query",
            "Bounded read-only SQL on ai_query views.",
            &["question", "sql"],
        )
    },
];

/// Resolves a registered M1 tool descriptor by exact tool name.
pub fn find_tool(name: &str) -> Option<&'static McpToolDescriptor> {
    M1_TOOLS.iter().find(|t| t.name == name)
}

/// Builds the MCP `initialize` capabilities handshake payload.
pub fn initialize_payload() -> Value {
    json!({
        "protocolVersion": PROTOCOL_VERSION,
        "capabilities": { "tools": { "listChanged": false } },
        "serverInfo": { "name": SERVER_NAME, "version": env!("CARGO_PKG_VERSION") },
        "instructions": "Kernel-gated MedBrains HIS MCP server (M1). Every response is PHI-redacted and audited under the signed-in user's permissions. Writes are proposals/drafts only; clinicians approve all clinical changes."
    })
}

/// Builds the authenticated `GET /api/mcp` discovery metadata payload.
pub fn discovery_payload(tool_names: &[&str]) -> Value {
    json!({
        "name": SERVER_NAME, "version": env!("CARGO_PKG_VERSION"), "protocolVersion": PROTOCOL_VERSION,
        "transport": "streamable-http", "mode": "read_and_draft_only", "phiRedacted": true, "tools": tool_names
    })
}

/// Renders one registered tool descriptor as an MCP `tools/list` schema entry.
pub fn tool_schema(desc: &McpToolDescriptor) -> Value {
    let ro = desc.mode == ToolMode::ReadOnly;
    json!({
        "name": desc.name, "description": desc.description,
        "inputSchema": { "type": "object", "required": desc.required_args, "properties": tool_properties(desc.name) },
        "annotations": { "readOnlyHint": ro, "destructiveHint": false, "idempotentHint": ro }
    })
}

/// Returns the JSON Schema `properties` map for a registered M1 tool.
fn tool_properties(name: &str) -> Value {
    let (uuid, text) = (
        json!({ "type": "string", "format": "uuid" }),
        json!({ "type": "string" }),
    );
    match name {
        "get_patient_overview" => json!({ "patient_id": uuid }),
        "check_drug_safety" => json!({ "patient_id": uuid, "drug": text }),
        "draft_prescription" => json!({ "patient_id": uuid, "drug": text, "dose": text }),
        "aggregate" => json!({ "metric": text, "range": text }),
        "list_apis" => json!({ "query": text }),
        "query" => json!({ "question": text, "sql": text }),
        _ => json!({}),
    }
}

/// Evaluates base MCP session access (`ai.assistant.use`) as a three-valued [`Outcome`].
pub fn authorize_mcp_session(claims: &Claims) -> Outcome {
    permission_outcome(claims, USE)
}

/// Evaluates whether `claims` may call `tool_name`, preserving `Outcome::Unknown`.
pub fn authorize_tool_call(claims: &Claims, tool_name: &str) -> Result<Outcome, McpPolicyError> {
    let Some(tool) = find_tool(tool_name) else {
        return Err(McpPolicyError::UnknownTool(tool_name.to_owned()));
    };
    let session = authorize_mcp_session(claims);
    let Some(extra) = tool.required_permission else {
        return Ok(session);
    };
    Ok(combine_outcomes(session, permission_outcome(claims, extra)))
}

/// Lists M1 tool schemas permitted for `claims`, failing explicitly on `Deny` or `Unknown`.
pub fn permitted_tools(claims: &Claims) -> Result<Vec<Value>, Outcome> {
    let session = authorize_mcp_session(claims);
    if session != Outcome::Allow {
        return Err(session);
    }
    let mut defs = Vec::with_capacity(M1_TOOLS.len());
    for tool in M1_TOOLS {
        match tool
            .required_permission
            .map(|p| permission_outcome(claims, p))
        {
            None | Some(Outcome::Allow) => defs.push(tool_schema(tool)),
            Some(Outcome::Deny) => {}
            Some(Outcome::Unknown) => return Err(Outcome::Unknown),
        }
    }
    Ok(defs)
}

/// Kleene conjunction for two [`Outcome`] values (`Deny` wins over `Unknown`).
const fn combine_outcomes(a: Outcome, b: Outcome) -> Outcome {
    match (a, b) {
        (Outcome::Deny, _) | (_, Outcome::Deny) => Outcome::Deny,
        (Outcome::Unknown, _) | (_, Outcome::Unknown) => Outcome::Unknown,
        (Outcome::Allow, Outcome::Allow) => Outcome::Allow,
    }
}

/// Parses optional `patient_id` UUID from tool arguments without echoing raw input.
/// Fails closed if the key is present as null, non-string, blank, or invalid UUID.
pub fn parse_optional_patient_id(args: &Value) -> Result<Option<Uuid>, McpPolicyError> {
    match args.get("patient_id") {
        None => Ok(None),
        Some(Value::String(s)) if !s.trim().is_empty() => Uuid::parse_str(s.trim())
            .map(Some)
            .map_err(|_| McpPolicyError::InvalidPatientId),
        Some(_) => Err(McpPolicyError::InvalidPatientId),
    }
}

/// Builds the delegated [`ActingAgent`] audit record for an MCP tool call.
pub fn mcp_acting_agent(run_id: Uuid) -> ActingAgent {
    ActingAgent {
        kind: ActorKind::AiAgent,
        agent: "mcp_server".to_owned(),
        model: "mcp-client".to_owned(),
        run_id,
        conversation_id: None,
    }
}

/// Wraps redacted text in an MCP `tools/call` result with AI provenance metadata.
pub fn tool_result_payload(text: &str, is_error: bool) -> Value {
    json!({
        "content": [{ "type": "text", "text": text }],
        "isError": is_error,
        "_meta": { "aiGenerated": true, "phiRedacted": true }
    })
}
