import { describe, expect, it } from "vitest";
import { DEFAULT_DOT_PHRASES, expandDotPhraseInText, renderDotPhraseBody } from "./dot-phrases";

describe("dot-phrases", () => {
  it("renders @DATE@ token deterministically", () => {
    const fixed = new Date("2026-12-10T10:00:00Z");
    expect(renderDotPhraseBody("Review on @DATE@", fixed)).toBe("Review on 2026-12-10");
  });

  it("expands .dm2 inside plain text and HTML paragraphs", () => {
    const fixed = new Date("2026-12-10T10:00:00Z");
    const plain = expandDotPhraseInText("Plan: .dm2", DEFAULT_DOT_PHRASES, fixed);
    expect(plain.expanded).toBe(true);
    expect(plain.text).toContain("Type 2 Diabetes Mellitus");
    expect(plain.text).toContain("2026-12-10");

    const html = expandDotPhraseInText("<p>.normal</p>", DEFAULT_DOT_PHRASES, fixed);
    expect(html.expanded).toBe(true);
    expect(html.text).toContain("CVS: S1 S2 normal");
  });

  it("does not alter text when no dot phrase matches", () => {
    const res = expandDotPhraseInText("<p>BP 120/80 mmHg</p>", DEFAULT_DOT_PHRASES);
    expect(res.expanded).toBe(false);
    expect(res.text).toBe("<p>BP 120/80 mmHg</p>");
  });
});
