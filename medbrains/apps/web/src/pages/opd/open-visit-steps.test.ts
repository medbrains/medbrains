// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  nextOpenVisitStep,
  type OpenVisitDeps,
  runOpenVisit,
  VisitNotOpenableError,
} from "./open-visit-steps";

const notFound = () => Promise.reject(new Error("not found"));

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

  it("opens a started or finished visit and refuses a no-show", () => {
    expect(nextOpenVisitStep("in_consultation", false)).toBe("open");
    expect(nextOpenVisitStep("completed", true)).toBe("open");
    expect(nextOpenVisitStep("no_show", true)).toBe("blocked");
  });
});

describe("runOpenVisit", () => {
  it("calls then starts a waiting patient, in that order", async () => {
    const { deps, made } = server();
    await runOpenVisit("waiting", true, deps);
    expect(made).toEqual(["call", "start"]);
  });

  it("stops at the first refusal and does not start after a failed call", async () => {
    const { deps, made } = server({ call: () => Promise.reject(new Error("Failed to fetch")) });
    await expect(runOpenVisit("waiting", true, deps)).rejects.toThrow("Failed to fetch");
    expect(made).toEqual([]);
  });

  it("carries on from where a colleague left the row", async () => {
    const { deps, made } = server({ call: notFound, reread: async () => "called" });
    await runOpenVisit("waiting", true, deps);
    expect(made).toEqual(["start"]);
  });

  it("opens without starting again when a colleague already started the visit", async () => {
    const { deps, made } = server({ call: notFound, reread: async () => "in_consultation" });
    await runOpenVisit("waiting", true, deps);
    expect(made).toEqual([]);
  });

  it("reports a refusal the re-read does not explain, rather than looping on it", async () => {
    const { deps } = server({ start: notFound, reread: async () => "called" });
    await expect(runOpenVisit("called", true, deps)).rejects.toThrow("not found");
  });

  it("refuses a row that became a no-show meanwhile", async () => {
    const { deps } = server({ call: notFound, reread: async () => "no_show" });
    await expect(runOpenVisit("waiting", true, deps)).rejects.toBeInstanceOf(VisitNotOpenableError);
  });
});
