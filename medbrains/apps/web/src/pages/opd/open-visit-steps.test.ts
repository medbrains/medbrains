// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  doctorQueueParams,
  nextOpenVisitStep,
  type OpenVisitDeps,
  runOpenVisit,
  VisitNotOpenableError,
} from "./open-visit-steps";

const notFound = () => Promise.reject(new Error("not found"));
const today = (status: string) => ({ status, isEarlierDay: false });
const earlier = (status: string) => ({ status, isEarlierDay: true });

/** Deps that record the calls made, answering each step with the status the server would. */
function server(overrides: Partial<OpenVisitDeps> = {}) {
  const made: string[] = [];
  const answer = (step: string, status: string) => async () => {
    made.push(step);
    return { status };
  };
  const deps: OpenVisitDeps = {
    call: answer("call", "called"),
    start: answer("start", "in_consultation"),
    reread: async () => null,
    ...overrides,
  };
  return { deps, made };
}

describe("nextOpenVisitStep", () => {
  it("calls a waiting patient only for a token manager", () => {
    expect(nextOpenVisitStep("waiting", true)).toBe("call");
    expect(nextOpenVisitStep("waiting", false)).toBe("blocked");
  });

  it("starts a called patient for a token manager and just opens for anyone else", () => {
    expect(nextOpenVisitStep("called", true)).toBe("start");
    expect(nextOpenVisitStep("called", false)).toBe("open");
  });

  it("starts an earlier day's waiting patient without calling the token", () => {
    expect(nextOpenVisitStep("waiting", true, true)).toBe("start");
    expect(nextOpenVisitStep("waiting", false, true)).toBe("blocked");
    expect(nextOpenVisitStep("called", true, true)).toBe("start");
  });

  it("opens a started or finished visit and refuses a no-show", () => {
    expect(nextOpenVisitStep("in_consultation", false)).toBe("open");
    expect(nextOpenVisitStep("completed", true)).toBe("open");
    expect(nextOpenVisitStep("no_show", true)).toBe("blocked");
  });
});

describe("runOpenVisit", () => {
  it("calls then starts a waiting patient, in that order", async () => {
    const { deps, made } = server();
    await runOpenVisit(today("waiting"), true, deps);
    expect(made).toEqual(["call", "start"]);
  });

  it("never calls an earlier day's waiting patient, so the board announces nothing", async () => {
    const { deps, made } = server();
    await runOpenVisit(earlier("waiting"), true, deps);
    expect(made).toEqual(["start"]);
  });

  it("re-reads an earlier day's row a colleague started first and opens it", async () => {
    const { deps, made } = server({ start: notFound, reread: async () => "in_consultation" });
    await runOpenVisit(earlier("waiting"), true, deps);
    expect(made).toEqual([]);
  });

  it("stops at the first refusal and does not start after a failed call", async () => {
    const { deps, made } = server({ call: () => Promise.reject(new Error("Failed to fetch")) });
    await expect(runOpenVisit(today("waiting"), true, deps)).rejects.toThrow("Failed to fetch");
    expect(made).toEqual([]);
  });

  it("carries on from where a colleague left the row", async () => {
    const { deps, made } = server({ call: notFound, reread: async () => "called" });
    await runOpenVisit(today("waiting"), true, deps);
    expect(made).toEqual(["start"]);
  });

  it("opens without starting again when a colleague already started the visit", async () => {
    const { deps, made } = server({ call: notFound, reread: async () => "in_consultation" });
    await runOpenVisit(today("waiting"), true, deps);
    expect(made).toEqual([]);
  });

  it("reports a refusal the re-read does not explain, rather than looping on it", async () => {
    const { deps } = server({ start: notFound, reread: async () => "called" });
    await expect(runOpenVisit(today("called"), true, deps)).rejects.toThrow("not found");
  });

  it("refuses a row that became a no-show meanwhile", async () => {
    const { deps } = server({ call: notFound, reread: async () => "no_show" });
    await expect(runOpenVisit(today("waiting"), true, deps)).rejects.toBeInstanceOf(
      VisitNotOpenableError,
    );
  });
});

describe("doctorQueueParams", () => {
  it("lists My patients with the visits assigned to nobody", () => {
    expect(doctorQueueParams(null, "me")).toEqual({ doctor_id: "me", include_unassigned: "true" });
  });

  it("matches a doctor picked in the filter exactly, even with My patients on", () => {
    expect(doctorQueueParams("dr-b", "me")).toEqual({ doctor_id: "dr-b" });
  });

  it("filters nothing with My patients off and no doctor picked", () => {
    expect(doctorQueueParams(null, null)).toEqual({});
  });
});
