/**
 * Offline-first Pre-OPD Patient Brief runner that combines deterministic local
 * clinical tools with optional local OpenAI-compatible E4B tool calling.
 */
import {
  type ClinicalScoreItem,
  type ClinicRecordsInput,
  calculateClinicalScoresTool,
  type GuidelineCitation,
  getPatientHistoryTool,
  type PatientHistoryBundle,
  searchClinicGuidelinesTool,
} from "./clinicalTools";

export type { ClinicalScoreItem, GuidelineCitation, PatientHistoryBundle };

export interface PreOpdBriefResult {
  patient: string;
  summary: string;
  scores: ClinicalScoreItem[];
  citations: GuidelineCitation[];
  engine: "local_e4b_tools" | "offline_tool_engine";
  toolsUsed: string[];
}

export interface LocalLlmConfig {
  endpointUrl?: string;
  model?: string;
}

/** Formats a deterministic offline Pre-OPD brief when no local LLM server is reachable. */
function buildDeterministicSummary(
  history: PatientHistoryBundle,
  scores: ClinicalScoreItem[],
): string {
  const allergyText = history.allergies.length > 0 ? history.allergies.join(", ") : "NKDA";
  const visitText = history.recentVisits[0]
    ? `${history.recentVisits[0].complaint} (${history.recentVisits[0].status})`
    : "No prior visits recorded";
  const medsText = history.activeMeds.length > 0 ? history.activeMeds.join("; ") : "None recorded";
  const flagText =
    scores
      .filter((s) => s.severity !== "normal")
      .map((s) => `${s.name}: ${s.value}`)
      .join("; ") || "No vital red flags";
  return `Patient ${history.patient} (${history.ageSex}) · Allergies: ${allergyText}. Latest complaint: ${visitText}. Active meds: ${medsText}. Flags: ${flagText}.`;
}

/** Safely extracts a string field from a JSON-encoded tool argument object. */
function readJsonArg(argsJson: string, key: string): string {
  try {
    const parsed: unknown = JSON.parse(argsJson || "{}");
    if (typeof parsed === "object" && parsed !== null && key in parsed) {
      const val = Reflect.get(parsed, key);
      return typeof val === "string" ? val : "";
    }
  } catch {
    return "";
  }
  return "";
}

/** Executes a single OpenAI-compatible tool call against the local deterministic tool registry. */
function executeLocalToolCall(name: string, argsJson: string, input: ClinicRecordsInput): string {
  if (name === "get_patient_history") {
    return JSON.stringify(getPatientHistoryTool(input));
  }
  if (name === "calculate_clinical_scores") {
    return JSON.stringify(calculateClinicalScoresTool(readJsonArg(argsJson, "vitals")));
  }
  if (name === "search_clinic_guidelines") {
    return JSON.stringify(searchClinicGuidelinesTool(readJsonArg(argsJson, "query")));
  }
  return JSON.stringify({ error: `Unknown tool: ${name}` });
}

interface OpenAiToolCall {
  id: string;
  function: { name: string; arguments: string };
}

interface OpenAiMessage {
  content?: string | null;
  tool_calls?: OpenAiToolCall[];
}

/** Type guard for an OpenAI-compatible tool call entry. */
function isOpenAiToolCall(item: unknown): item is OpenAiToolCall {
  if (typeof item !== "object" || item === null) return false;
  const id = Reflect.get(item, "id");
  const fn = Reflect.get(item, "function");
  if (typeof id !== "string" || typeof fn !== "object" || fn === null) return false;
  return (
    typeof Reflect.get(fn, "name") === "string" && typeof Reflect.get(fn, "arguments") === "string"
  );
}

/** Extracts the first assistant message from an untyped OpenAI-compatible JSON payload. */
function extractFirstMessage(payload: unknown): OpenAiMessage | null {
  if (typeof payload !== "object" || payload === null) return null;
  const choices = Reflect.get(payload, "choices");
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first: unknown = choices[0];
  if (typeof first !== "object" || first === null) return null;
  const msg: unknown = Reflect.get(first, "message");
  if (typeof msg !== "object" || msg === null) return null;
  const contentVal = Reflect.get(msg, "content");
  const toolCallsVal = Reflect.get(msg, "tool_calls");
  const tool_calls = Array.isArray(toolCallsVal)
    ? toolCallsVal.filter(isOpenAiToolCall)
    : undefined;
  return { content: typeof contentVal === "string" ? contentVal : null, tool_calls };
}

const TOOL_SCHEMAS = [
  {
    type: "function",
    function: {
      name: "get_patient_history",
      description: "Pull local patient visits, allergies, vitals, meds, labs.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "calculate_clinical_scores",
      description: "Compute BP stage, SpO2, qSOFA, fever in code.",
      parameters: {
        type: "object",
        properties: { vitals: { type: "string" } },
        required: ["vitals"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_clinic_guidelines",
      description: "Search cited local clinic guidelines.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
    },
  },
];

/** Runs bounded tool-calling (max 3 rounds) against a local OpenAI-compatible E4B endpoint. */
async function tryLocalE4bBrief(
  endpointUrl: string,
  model: string,
  input: ClinicRecordsInput,
): Promise<{ summary: string; toolsUsed: string[] } | null> {
  const base = endpointUrl.replace(/\/+$/, "");
  const messages: Array<Record<string, unknown>> = [
    {
      role: "system",
      content:
        "You prepare concise pre-OPD briefs for doctors. Always call tools before summarizing. Never invent vitals or meds.",
    },
    { role: "user", content: `Prepare a pre-OPD brief for patient ${input.patient}.` },
  ];
  const toolsUsed: string[] = [];
  for (let round = 0; round < 3; round += 1) {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, tools: TOOL_SCHEMAS, temperature: 0.1 }),
    });
    if (!res.ok) return null;
    const msg = extractFirstMessage(await res.json());
    if (!msg) return null;
    if (!msg.tool_calls?.length) {
      return msg.content?.trim() ? { summary: msg.content.trim(), toolsUsed } : null;
    }
    messages.push({ role: "assistant", content: msg.content ?? "", tool_calls: msg.tool_calls });
    for (const call of msg.tool_calls) {
      toolsUsed.push(call.function.name);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: executeLocalToolCall(call.function.name, call.function.arguments, input),
      });
    }
  }
  return null;
}

/** Generates a Pre-OPD brief using local E4B tool-calling or offline deterministic tools. */
export async function generatePreOpdBrief(
  input: ClinicRecordsInput,
  llm?: LocalLlmConfig,
): Promise<PreOpdBriefResult> {
  const history = getPatientHistoryTool(input);
  const scores = calculateClinicalScoresTool(history.latestVitals);
  const query = [
    history.recentVisits[0]?.complaint ?? "",
    history.latestVitals,
    ...history.activeMeds,
  ].join(" ");
  const citations = searchClinicGuidelinesTool(query);
  const endpoint = llm?.endpointUrl?.trim();
  if (endpoint) {
    const localRun = await tryLocalE4bBrief(
      endpoint,
      llm?.model?.trim() || "medgemma-2-e4b",
      input,
    ).catch(() => null);
    if (localRun) {
      return {
        patient: input.patient,
        summary: localRun.summary,
        scores,
        citations,
        engine: "local_e4b_tools",
        toolsUsed: localRun.toolsUsed,
      };
    }
  }
  return {
    patient: input.patient,
    summary: buildDeterministicSummary(history, scores),
    scores,
    citations,
    engine: "offline_tool_engine",
    toolsUsed: ["get_patient_history", "calculate_clinical_scores", "search_clinic_guidelines"],
  };
}
