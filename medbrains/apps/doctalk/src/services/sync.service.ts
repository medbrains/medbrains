/**
 * Multi-device PostgreSQL clinic sync and MedBrains AWS Transcribe + Bedrock voice
 * dictation client for api.docta.lk.
 */
import type { ClinicState, VisitItem } from "../store/clinicTypes";
import { authFetch } from "./auth.service";

export interface ClinicSyncSnapshot {
  updatedAt: string;
  clinic: ClinicState["clinic"];
  visits: ClinicState["visits"];
  caseSheets: ClinicState["caseSheets"];
  pharmacy: ClinicState["pharmacy"];
  labs: ClinicState["labs"];
  beds: ClinicState["beds"];
  callbacks: ClinicState["callbacks"];
  catalogMeds: ClinicState["catalogMeds"];
  catalogLabs: ClinicState["catalogLabs"];
  bills: ClinicState["bills"];
  offerings?: ClinicState["offerings"];
}

export interface MedBrainsVoiceDraft {
  transcript: string;
  assessment: string;
  plan: string;
  meds: string[];
  labs: string[];
  sttAdapter: string;
  encounterId: string;
  status: string;
  statusMessage?: string;
}

interface DictationSessionResponse {
  id: string;
  encounter_id: string;
  status: string;
  message?: string | null;
  stt_adapter?: string | null;
  transcript?: string | null;
  draft?: {
    assessment?: string | null;
    plan?: string | null;
    chief_complaint?: string | null;
    diagnoses?: Array<{ text?: string; code?: string }>;
    medications?: Array<{ name?: string; dose?: string; frequency?: string }>;
    investigations?: Array<{ name?: string }>;
  } | null;
}

/** Enables public online booking on the tenant so EasyBook embeds work immediately. */
export async function enablePublicBooking(serverBase: string): Promise<void> {
  await authFetch(serverBase, "/api/setup/settings", {
    method: "PUT",
    contentType: "application/json",
    body: JSON.stringify({ category: "public_booking", key: "enabled", value: true }),
  }).catch(() => undefined);
}

/** Merges record arrays by key, keeping remote-only items and letting local items win on conflict. */
function mergeByKey<T>(
  remote: readonly T[] = [],
  local: readonly T[] = [],
  keyOf: (item: T) => string,
): T[] {
  const merged = new Map<string, T>();
  for (const item of remote) {
    merged.set(keyOf(item), item);
  }
  for (const item of local) {
    merged.set(keyOf(item), item);
  }
  return Array.from(merged.values());
}

/** Extracts a record's `id` key for snapshot merging. */
function byId(item: { id: string }): string {
  return item.id;
}

/** Extracts a catalog item's `name` key for snapshot merging. */
function byName(item: { name: string }): string {
  return item.name;
}

/** Merges a local clinic snapshot with a concurrent remote snapshot without dropping remote-only records. */
export function mergeClinicSnapshots(
  local: ClinicSyncSnapshot,
  remote: ClinicSyncSnapshot,
): ClinicSyncSnapshot {
  const localIsNewer = (local.updatedAt ?? "") >= (remote.updatedAt ?? "");
  return {
    updatedAt: localIsNewer ? local.updatedAt : remote.updatedAt,
    clinic: localIsNewer ? local.clinic : remote.clinic,
    visits: mergeByKey(remote.visits, local.visits, byId),
    caseSheets: mergeByKey(remote.caseSheets, local.caseSheets, byId),
    pharmacy: mergeByKey(remote.pharmacy, local.pharmacy, byId),
    labs: mergeByKey(remote.labs, local.labs, byId),
    beds: mergeByKey(remote.beds, local.beds, byId),
    callbacks: mergeByKey(remote.callbacks, local.callbacks, byId),
    catalogMeds: mergeByKey(remote.catalogMeds, local.catalogMeds, byName),
    catalogLabs: mergeByKey(remote.catalogLabs, local.catalogLabs, byName),
    bills: mergeByKey(remote.bills, local.bills, byId),
    offerings: mergeByKey(remote.offerings, local.offerings, byId),
  };
}

/** Pushes the clinic's Mini-HIMS workspace snapshot to tenant-isolated PostgreSQL on api.docta.lk. */
export async function pushClinicSnapshot(
  serverBase: string,
  snapshot: ClinicSyncSnapshot,
  options?: { mergeRemote?: boolean },
): Promise<ClinicSyncSnapshot> {
  let payload = snapshot;
  if (options?.mergeRemote) {
    const remote = await pullClinicSnapshot(serverBase).catch(() => null);
    if (remote) {
      payload = mergeClinicSnapshots(snapshot, remote);
    }
  }
  const res = await authFetch(serverBase, "/api/setup/settings", {
    method: "PUT",
    contentType: "application/json",
    body: JSON.stringify({
      category: "doctalk",
      key: "workspace",
      value: payload,
    }),
  });
  if (!res.ok) {
    throw new Error(
      res.status === 401
        ? "Session expired — click Sign In at top right to reconnect"
        : `Sync push failed (HTTP ${res.status})`,
    );
  }
  return payload;
}

/** Pulls the latest clinic workspace snapshot from tenant-isolated PostgreSQL on api.docta.lk. */
export async function pullClinicSnapshot(serverBase: string): Promise<ClinicSyncSnapshot | null> {
  const res = await authFetch(serverBase, "/api/setup/settings?category=doctalk", {
    method: "GET",
  });
  if (!res.ok) {
    throw new Error(
      res.status === 401
        ? "Session expired — click Sign In at top right to reconnect"
        : `Sync pull failed (HTTP ${res.status})`,
    );
  }
  const rows = (await res.json()) as Array<{ key?: string; value?: unknown }>;
  const match = rows.find((r) => r.key === "workspace");
  if (!match?.value || typeof match.value !== "object") return null;
  return match.value as ClinicSyncSnapshot;
}

/** Estimates an ISO YYYY-MM-DD date of birth from a visit's ageSex label (e.g. "45", "34M"). */
function estimateDobFromAgeSex(ageSex: string): string {
  const match = /\d+/.exec(ageSex);
  const age = match ? Math.min(110, Math.max(0, Number.parseInt(match[0], 10))) : 35;
  const year = new Date().getFullYear() - age;
  return `${year}-01-01`;
}

/** Normalizes a phone string to 10 valid digits for MedBrains patient registration rules. */
function normalizePhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return "9999900000";
}

/** Ensures a real PostgreSQL patient exists on api.docta.lk with IPSG.1-compliant fields. */
async function ensureRemotePatient(serverBase: string, visit: VisitItem): Promise<string> {
  const parts = visit.patient.trim().split(/\s+/);
  const firstName = parts[0] || "Patient";
  const lastName = parts.slice(1).join(" ");
  const sex = visit.ageSex.toUpperCase().includes("F") ? "female" : "male";

  const pRes = await authFetch(serverBase, "/api/patients", {
    method: "POST",
    contentType: "application/json",
    body: JSON.stringify({
      first_name: firstName,
      last_name: lastName,
      gender: sex,
      phone: normalizePhoneDigits(visit.phone || ""),
      date_of_birth: estimateDobFromAgeSex(visit.ageSex || ""),
      is_dob_estimated: true,
    }),
  });
  if (!pRes.ok) {
    const detail = await pRes.text().catch(() => "");
    throw new Error(
      pRes.status === 401
        ? "Session expired — click Cloud Synced / Sign In at top right to reconnect"
        : `Patient sync failed (HTTP ${pRes.status}${detail ? `: ${detail.slice(0, 120)}` : ""})`,
    );
  }
  const patient = (await pRes.json()) as { id?: string; patient?: { id?: string } };
  const patientId = patient.id ?? patient.patient?.id;
  if (!patientId) throw new Error("Server did not return a patient id");
  return patientId;
}

const DEFAULT_DEPT_CACHE = new Map<string, string>();

/** Clears per-server cached clinic identifiers (call on sign-out or tenant switch). */
export function clearSyncCaches(): void {
  DEFAULT_DEPT_CACHE.clear();
}

/** Ensures the clinic has at least one clinical OPD department and returns its UUID. */
async function ensureDefaultDepartment(serverBase: string): Promise<string> {
  const cached = DEFAULT_DEPT_CACHE.get(serverBase);
  if (cached) return cached;
  const listRes = await authFetch(serverBase, "/api/setup/departments", { method: "GET" });
  if (listRes.ok) {
    const rows = (await listRes.json()) as Array<{ id: string }>;
    if (rows[0]?.id) {
      DEFAULT_DEPT_CACHE.set(serverBase, rows[0].id);
      return rows[0].id;
    }
  }
  const createRes = await authFetch(serverBase, "/api/setup/departments", {
    method: "POST",
    contentType: "application/json",
    body: JSON.stringify({
      code: "OPD",
      name: "General OPD",
      department_type: "clinical",
    }),
  });
  if (!createRes.ok) {
    const detail = await createRes.text().catch(() => "");
    throw new Error(
      `Department setup failed (HTTP ${createRes.status}${detail ? `: ${detail.slice(0, 100)}` : ""})`,
    );
  }
  const created = (await createRes.json()) as { id: string };
  DEFAULT_DEPT_CACHE.set(serverBase, created.id);
  return created.id;
}

/** Ensures a real PostgreSQL patient + OPD encounter exists for MedBrains AWS Transcribe dictation. */
async function ensureRemoteOpdEncounter(serverBase: string, visit: VisitItem): Promise<string> {
  const [patientId, departmentId] = await Promise.all([
    ensureRemotePatient(serverBase, visit),
    ensureDefaultDepartment(serverBase),
  ]);

  const eRes = await authFetch(serverBase, "/api/opd/encounters", {
    method: "POST",
    contentType: "application/json",
    body: JSON.stringify({
      patient_id: patientId,
      department_id: departmentId,
      chief_complaint: visit.complaint || "Telehealth consultation",
    }),
  });
  if (!eRes.ok) {
    const detail = await eRes.text().catch(() => "");
    throw new Error(
      `OPD encounter creation failed (HTTP ${eRes.status}${detail ? `: ${detail.slice(0, 100)}` : ""})`,
    );
  }
  const enc = (await eRes.json()) as { id?: string; encounter?: { id: string } };
  const encId = enc.id ?? enc.encounter?.id;
  if (!encId) throw new Error("Server did not return an encounter id");
  return encId;
}

/** Converts a MedBrains dictation draft response into DocTalk EMR fields. */
function mapDictationToDraft(
  session: DictationSessionResponse,
  encounterId: string,
): MedBrainsVoiceDraft {
  const draft = session.draft;
  const diagList = (draft?.diagnoses ?? [])
    .map((d) => [d.text, d.code ? `[${d.code}]` : ""].filter(Boolean).join(" "))
    .filter(Boolean);
  const assessment = draft?.assessment || diagList.join("; ") || "";
  const meds = (draft?.medications ?? [])
    .map((m) => [m.name, m.dose, m.frequency].filter(Boolean).join(" "))
    .filter(Boolean);
  const labs = (draft?.investigations ?? []).map((i) => i.name ?? "").filter(Boolean);

  return {
    transcript: session.transcript ?? "",
    assessment,
    plan: draft?.plan ?? "",
    meds,
    labs,
    sttAdapter: session.stt_adapter ?? "aws_transcribe",
    encounterId,
    status: session.status,
    statusMessage: session.message ?? undefined,
  };
}

/**
 * Uploads recorded consultation audio to MedBrains' live AWS Transcribe + Bedrock AI
 * dictation endpoint and polls until the structured SOAP draft is ready.
 */
export async function submitMedBrainsVoiceDictation(
  serverBase: string,
  visit: VisitItem,
  audio: Blob,
  durationMs: number,
  lang: string,
  existingEncounterId?: string,
): Promise<MedBrainsVoiceDraft> {
  const clean = serverBase.trim().replace(/\/+$/, "");
  const encounterId = existingEncounterId || (await ensureRemoteOpdEncounter(clean, visit));
  const qs = `duration_ms=${Math.max(500, Math.round(durationMs))}&source=recorded&lang=${encodeURIComponent(lang)}`;

  const uploadRes = await authFetch(clean, `/api/opd/encounters/${encounterId}/dictations?${qs}`, {
    method: "POST",
    contentType: audio.type || "audio/webm",
    body: audio,
  });
  if (!uploadRes.ok) {
    const detail = await uploadRes.text().catch(() => "");
    throw new Error(
      `MedBrains Voice failed (HTTP ${uploadRes.status}${detail ? `: ${detail.slice(0, 80)}` : ""})`,
    );
  }
  let latest = (await uploadRes.json()) as DictationSessionResponse;

  const maxPolls = 18;
  for (let i = 0; i < maxPolls && latest.status === "processing"; i += 1) {
    const delayMs = Math.min(3000, Math.round(1000 * 1.4 ** i));
    await new Promise((r) => setTimeout(r, delayMs));
    const pollRes = await authFetch(clean, `/api/opd/encounters/${encounterId}/dictations/latest`, {
      method: "GET",
    });
    if (pollRes.ok) {
      const next = (await pollRes.json()) as DictationSessionResponse | null;
      if (next) latest = next;
    }
  }

  if (latest.status === "failed") {
    throw new Error(latest.message || "AWS Transcribe / AI structuring failed");
  }
  return mapDictationToDraft(latest, encounterId);
}

export interface ProvisionedMeetRoom {
  meetingUrl: string;
  consultationId: string;
}

export interface MeetTranscriptSyncResult {
  status: "synced" | "pending" | "unavailable";
  transcript?: string;
  message?: string;
}

/**
 * Provisions a real Google Meet room via api.docta.lk's live Google Workspace outbox handler.
 * Returns the real https://meet.google.com/xxx-yyyy-zzz URL + consultation ID once created.
 */
export async function provisionLiveGoogleMeetRoom(
  serverBase: string,
  visit: VisitItem,
): Promise<ProvisionedMeetRoom | null> {
  const clean = serverBase.trim().replace(/\/+$/, "");
  let patientId: string;
  try {
    patientId = await ensureRemotePatient(clean, visit);
  } catch {
    return null;
  }

  const cRes = await authFetch(clean, "/api/telemedicine/consultations", {
    method: "POST",
    contentType: "application/json",
    body: JSON.stringify({
      patient_id: patientId,
      provider: "google_meet",
      chief_complaint: visit.complaint || "Telehealth consult",
    }),
  });
  if (!cRes.ok) return null;
  const created = (await cRes.json()) as { id?: string; meeting_url?: string | null };
  if (created.id && created.meeting_url?.startsWith("https://meet.google.com/")) {
    return { meetingUrl: created.meeting_url, consultationId: created.id };
  }
  if (!created.id) return null;

  for (let i = 0; i < 6; i += 1) {
    const delayMs = Math.min(3000, Math.round(800 * 1.4 ** i));
    await new Promise((r) => setTimeout(r, delayMs));
    const gRes = await authFetch(clean, `/api/telemedicine/consultations/${created.id}`, {
      method: "GET",
    });
    if (gRes.ok) {
      const row = (await gRes.json()) as { meeting_url?: string | null };
      if (row.meeting_url?.startsWith("https://meet.google.com/")) {
        return { meetingUrl: row.meeting_url, consultationId: created.id };
      }
    }
  }
  return null;
}

/** Pulls a Google Meet cloud transcript into DocTalk once the Google Meet call has ended. */
export async function syncGoogleMeetTranscript(
  serverBase: string,
  consultationId: string,
): Promise<MeetTranscriptSyncResult> {
  const clean = serverBase.trim().replace(/\/+$/, "");
  try {
    const res = await authFetch(
      clean,
      `/api/telemedicine/consultations/${encodeURIComponent(consultationId)}/sync-transcript`,
      { method: "POST" },
    );
    if (res.status === 404 || res.status === 501) {
      return {
        status: "unavailable",
        message:
          "Google Meet cloud transcript sync is not configured for this clinic yet; use DocTalk Call + Mic Recording.",
      };
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return {
        status: "unavailable",
        message: detail.slice(0, 120) || `Transcript sync returned HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as {
      status?: string;
      transcript?: string;
      transcript_text?: string;
      message?: string;
    };
    const text = data.transcript || data.transcript_text || "";
    if (text.trim()) {
      return { status: "synced", transcript: text.trim() };
    }
    return {
      status: "pending",
      message:
        data.message ||
        "Google Meet cloud transcript is not ready yet (or requires Business Standard+).",
    };
  } catch {
    return {
      status: "unavailable",
      message: "Could not reach api.docta.lk to check Google Meet cloud transcript.",
    };
  }
}
