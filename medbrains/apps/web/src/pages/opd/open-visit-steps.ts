import { isStaleRowError } from "./queue-action-error";

/** What opening a queue row does next: move the token one step, open the visit, or refuse. */
export type OpenVisitStep = "call" | "start" | "open" | "blocked";

/** The server calls, starts and answers with the row's new status (`PUT /opd/queue/{id}/…`). */
export interface OpenVisitDeps {
  call: () => Promise<{ status: string }>;
  start: () => Promise<{ status: string }>;
  /** The row's status as the server has it now, or null when it is no longer in the queue. */
  reread: () => Promise<string | null>;
}

/** Thrown when the row cannot be opened from where it stands (no-show, cancelled, gone). */
export class VisitNotOpenableError extends Error {}

/**
 * The next step for a doctor opening this row. Somebody who may manage tokens
 * (`opd.token.manage`, the permission `call` and `start` require) opens a waiting
 * patient in one click: call, then start, then open. Anybody else opens only a
 * visit the desk has already called, as before. An earlier day's patient is started
 * uncalled (`/start` takes a waiting row): a call would announce yesterday's token.
 */
export function nextOpenVisitStep(
  status: string,
  canManageToken: boolean,
  isEarlierDay = false,
): OpenVisitStep {
  if (status === "in_consultation" || status === "completed") return "open";
  if (status === "called") return canManageToken ? "start" : "open";
  if (status === "waiting" && canManageToken) return isEarlierDay ? "start" : "call";
  return "blocked";
}

// ponytail: call + start + open is three steps; two more absorb a colleague moving the row meanwhile.
const MAX_STEPS = 5;

/** Runs one token step and answers the row's status after it; a step a colleague beat us to re-reads. */
async function takeStep(step: "call" | "start", current: string, deps: OpenVisitDeps) {
  try {
    return (await (step === "call" ? deps.call() : deps.start())).status;
  } catch (error) {
    if (!(error instanceof Error) || !isStaleRowError(error)) throw error;
    const fresh = await deps.reread();
    // Unmoved means the refusal was real (another department's visit, say): throw it as it came.
    if (fresh === null || fresh === current) throw error;
    return fresh;
  }
}

/**
 * Walks the row to "open": calls (today's rows) and starts in order, stopping on the first refusal
 * with its reason. A "not found" means somebody moved the row first, so it carries on
 * from the status the server has now.
 */
export async function runOpenVisit(
  row: { status: string; isEarlierDay: boolean },
  canManageToken: boolean,
  deps: OpenVisitDeps,
): Promise<void> {
  let current = row.status;
  for (let i = 0; i < MAX_STEPS; i += 1) {
    const step = nextOpenVisitStep(current, canManageToken, row.isEarlierDay);
    if (step === "open") return;
    if (step === "blocked") break;
    current = await takeStep(step, current, deps);
  }
  throw new VisitNotOpenableError(current);
}

/**
 * The queue's doctor filter: a doctor picked in the filter matches exactly; "My patients"
 * (`myId`) also lists visits assigned to nobody, since one desk account may register
 * everyone without a consultant (owner decision 2026-12-02).
 */
export function doctorQueueParams(
  pickedDoctorId: string | null,
  myId: string | null,
): Record<string, string> {
  if (pickedDoctorId) return { doctor_id: pickedDoctorId };
  return myId ? { doctor_id: myId, include_unassigned: "true" } : {};
}
