// @vitest-environment node

import type { Diagnosis, PrescriptionWithItems, QueueEntry } from "@medbrains/types";
import { describe, expect, it } from "vitest";
import {
  finishableQueueRow,
  finishVisitWarnings,
  OPD_QUEUE_ROW_ACTIONS,
  type OpdQueueRowActionPermissions,
  resolveOpdQueueRowActions,
} from "./opd-queue-actions";

const allPermissions: OpdQueueRowActionPermissions = {
  canManageToken: true,
  canOpenVisit: true,
  canRecordVitals: true,
};

function action(status: string, id: string, permissions = allPermissions) {
  const resolved = resolveOpdQueueRowActions({ status }, permissions);
  const match = resolved.find((item) => item.id === id);
  if (!match) {
    throw new Error(`Missing action ${id}`);
  }
  return match;
}

describe("OPD queue row actions", () => {
  it("exposes activation events and permission metadata for every action", () => {
    expect(OPD_QUEUE_ROW_ACTIONS).toHaveLength(6);
    for (const definition of OPD_QUEUE_ROW_ACTIONS) {
      expect(definition.activatesAfter).toEqual(["opd.encounter.created"]);
      expect(definition.requiredPermissions.length).toBeGreaterThan(0);
    }
  });

  it("lets a token manager open a waiting patient, since opening calls and starts them", () => {
    expect(action("waiting", "open_visit").enabled).toBe(true);
    expect(action("no_show", "open_visit").enabled).toBe(false);
  });

  it("keeps open visit disabled until called for someone who cannot manage tokens", () => {
    const viewer = { ...allPermissions, canManageToken: false };
    const waiting = action("waiting", "open_visit", viewer);
    expect(waiting.visible).toBe(true);
    expect(waiting.enabled).toBe(false);
    expect(waiting.disabledReasonText).toBe("Call patient before opening OPD visit");

    const called = action("called", "open_visit", viewer);
    expect(called.visible).toBe(true);
    expect(called.enabled).toBe(true);
  });

  it("moves token actions through waiting, called, and consultation states", () => {
    expect(action("waiting", "call_patient").enabled).toBe(true);
    expect(action("waiting", "start_consultation").visible).toBe(false);
    expect(action("called", "start_consultation").enabled).toBe(true);
    expect(action("called", "call_patient").visible).toBe(false);
    expect(action("in_consultation", "complete_visit").enabled).toBe(true);
    // The server's complete_queue_entry accepts a called row too.
    expect(action("called", "complete_visit").enabled).toBe(true);
    expect(action("waiting", "complete_visit").visible).toBe(false);
    expect(action("completed", "complete_visit").visible).toBe(false);
  });

  it("hides permission-denied workflow actions", () => {
    const permissions: OpdQueueRowActionPermissions = {
      canManageToken: false,
      canOpenVisit: true,
      canRecordVitals: false,
    };

    expect(action("waiting", "record_vitals", permissions).visible).toBe(false);
    expect(action("waiting", "call_patient", permissions).visible).toBe(false);
    expect(action("called", "open_visit", permissions).visible).toBe(true);
  });
});

const rx = (isSigned: boolean) =>
  ({ prescription: { is_signed: isSigned } }) as PrescriptionWithItems;
const row = (id: string, over: Partial<QueueEntry>) =>
  ({
    id,
    encounter_id: "e1",
    status: "in_consultation",
    doctor_id: null,
    kind: "primary",
    ...over,
  }) as QueueEntry;

describe("finishing a visit", () => {
  it("warns about a missing diagnosis and an unsigned prescription, and nothing else", () => {
    expect(finishVisitWarnings([], [rx(true), rx(false)])).toEqual([
      "No diagnosis recorded",
      "Prescription not signed",
    ]);
    expect(finishVisitWarnings([{ id: "d1" } as Diagnosis], [])).toEqual([]);
  });

  it("reports an unanswered diagnosis read as unchecked, never as no diagnosis", () => {
    expect(finishVisitWarnings(undefined, undefined)).toEqual(["Diagnoses could not be checked"]);
  });

  it("closes the doctor's own completable row, else the primary, never a waiting or finished one", () => {
    const primary = row("p", { doctor_id: "dr-a" });
    const mine = row("m", { doctor_id: "dr-b", kind: "cross_consult", status: "called" });
    expect(finishableQueueRow([primary, mine], "e1", "dr-b")?.id).toBe("m");
    expect(finishableQueueRow([primary, mine], "e1", "dr-c")?.id).toBe("p");
    const closed = [
      row("w", { status: "waiting" }),
      row("d", { status: "completed" }),
      row("x", { encounter_id: "e2" }),
    ];
    expect(finishableQueueRow(closed, "e1", undefined)).toBeNull();
  });
});
