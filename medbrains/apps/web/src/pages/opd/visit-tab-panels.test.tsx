import { describe, expect, it } from "vitest";
import { isVisitTabAllowed, TAB_PERMISSIONS } from "./visit-tab-panels";

describe("isVisitTabAllowed", () => {
  it("asks for the codes the tab's endpoints accept, any one of them", () => {
    const asked: (readonly string[])[] = [];
    const allowed = isVisitTabAllowed("investigations", (codes) => {
      asked.push(codes);
      return false;
    });
    expect(allowed).toBe(false);
    expect(asked).toEqual([TAB_PERMISSIONS.investigations]);
  });

  it("leaves a tab with no established code ungated rather than guessed", () => {
    expect(isVisitTabAllowed("prescriptions", () => false)).toBe(true);
  });
});
