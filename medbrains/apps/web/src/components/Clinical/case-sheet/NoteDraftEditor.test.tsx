import type { NoteSection } from "@medbrains/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";
import { NoteDraftEditor } from "./NoteDraftEditor";

const section = (code: string, title: string, text = ""): NoteSection =>
  ({ code, title, text, data: null, ai_assisted: false }) as NoteSection;

const SOAP = [
  section("subjective", "Subjective", "<p>Fever for 3 days</p>"),
  section("objective", "Objective"),
  section("assessment", "Assessment"),
  section("plan", "Plan"),
];

/** Answers the wide-screen query as a 1440px desktop would. */
function pretendWideScreen() {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: query.includes("min-width"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as MediaQueryList,
  );
}

/** Renders the editor for the four SOAP sections with spies for save and sign. */
function renderEditor() {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onSign = vi.fn().mockResolvedValue(undefined);
  render(
    <NoteDraftEditor
      initialSections={SOAP}
      liveSections={SOAP}
      patientId="p1"
      onSave={onSave}
      onSign={onSign}
    />,
  );
  return { onSave, onSign };
}

// ProseMirror measures the caret to scroll it into view; jsdom has no layout.
const noRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
Range.prototype.getClientRects ??= noRects as unknown as Range["getClientRects"];
Range.prototype.getBoundingClientRect ??= () => new DOMRect();

afterEach(() => vi.restoreAllMocks());

describe("writing a SOAP note", () => {
  it("stacks four sections under full headings on a tablet, each its own labelled field", async () => {
    renderEditor();
    for (const name of [
      "Subjective (history, complaints)",
      "Objective (exam, vitals)",
      "Assessment (diagnosis)",
      "Plan (treatment, advice, follow-up)",
    ]) {
      expect(await screen.findByRole("textbox", { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByText("Draft, not signed · saves as you type")).toBeVisible();
    expect(screen.getByRole("button", { name: "Sign note" })).toBeVisible();
  });

  it("puts each section in a full-word tab on a large screen, saying whether it is written", async () => {
    pretendWideScreen();
    renderEditor();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "SubjectiveWritten",
      "ObjectiveEmpty",
      "AssessmentEmpty",
      "PlanEmpty",
    ]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");

    // Alt+3 from inside the note jumps to Assessment.
    const subjective = await screen.findByRole("textbox", {
      name: "Subjective (history, complaints)",
    });
    subjective.focus();
    await userEvent.keyboard("{Alt>}3{/Alt}");
    await waitFor(() => expect(tabs[2]).toHaveAttribute("aria-selected", "true"));
  });

  it("saves now on Ctrl+Enter and never signs on its own", async () => {
    const { onSave, onSign } = renderEditor();
    (await screen.findByRole("textbox", { name: "Subjective (history, complaints)" })).focus();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]?.[0]).toContainEqual({
      code: "subjective",
      text: "<p>Fever for 3 days</p>",
    });
    expect(await screen.findByText(/Draft saved, not signed/)).toBeVisible();
    expect(onSign).not.toHaveBeenCalled();
  });
});
