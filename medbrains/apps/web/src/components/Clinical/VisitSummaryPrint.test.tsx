import { usePermissionStore } from "@medbrains/stores";
import type { Note, Vital } from "@medbrains/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";

vi.mock("@/services/branding.service", () => ({
  brandingService: {
    getBrandingMarks: () => Promise.resolve({ display_name: "Hospital 2", emblem: null }),
    getLetterhead: () =>
      Promise.resolve({
        hospital_name: "Hospital 2",
        logo_url: null,
        address_line_1: "1 Example Road",
        phone: null,
      }),
  },
}));

const { VisitSummaryPrint } = await import("./VisitSummaryPrint");

/** A consultation note with SOAP sections; synthetic data only. */
function note(status: Note["status"], assessment: string): Note {
  return {
    id: `note-${status}`,
    note_type_code: "consultation",
    status,
    author_name: "Dr Kavya Example",
    author_registration: "SYN-0001",
    signed_at: status === "signed" ? "2026-12-01T05:00:00Z" : null,
    amends_note_id: null,
    withheld: false,
    sections: [
      { code: "subjective", title: "S", text: "Fever for 2 days" },
      { code: "assessment", title: "A", text: assessment },
      { code: "plan", title: "P", text: "Fluids, review in 3 days" },
    ],
  } as Note;
}

/** Opens the preview as the encounter page does, on the visit's own date. */
function openSummary(notes: Note[], vitals: Vital[] = []) {
  render(
    <VisitSummaryPrint
      opened
      onClose={() => {}}
      patientName="Synthetic Patient"
      uhid="SYN-UHID-1"
      visitDate="2026-12-01"
      vitals={vitals}
      notes={notes}
      diagnoses={[]}
      prescriptions={[]}
      labOrders={[]}
      labCatalog={[]}
    />,
  );
}

describe("the printed visit summary", () => {
  beforeEach(() => {
    usePermissionStore
      .getState()
      .setPermissions("doctor", ["patients.view", "opd.visit.update", "dashboard.view"]);
  });

  it("carries the real hospital name, the visit's date, the doctor and the signed SOAP note", async () => {
    openSummary([note("signed", "<p>Viral <b>fever</b></p>"), note("draft", "Draft thought")]);
    expect(await screen.findByText("Hospital 2")).toBeVisible();
    expect(screen.getByText(/01 Dec 2026/)).toBeVisible();
    expect(screen.getByText("Dr Kavya Example")).toBeVisible();
    expect(screen.getByText("Viral fever")).toBeVisible();
    expect(screen.queryByText("Draft thought")).not.toBeInTheDocument();
    expect(
      screen.getByText(/^Signed in MedBrains by Dr Kavya Example, Reg\. no\. SYN-0001/),
    ).toBeVisible();
    expect(screen.queryByText(/Signature & Seal/)).not.toBeInTheDocument();
  });

  it("says the note is unsigned and prints no draft content", () => {
    openSummary([note("draft", "Draft thought")]);
    expect(screen.getByText("No signed consultation note for this visit.")).toBeVisible();
    expect(screen.queryByText("Draft thought")).not.toBeInTheDocument();
    expect(screen.getByText("Doctor's signature")).toBeVisible();
    expect(screen.getByText("Seal")).toBeVisible();
    expect(screen.queryByText(/Not signed/)).not.toBeInTheDocument();
  });

  it("prints the newest vitals, whatever order the list came in", () => {
    const at = (recorded_at: string, pulse: number) => ({ recorded_at, pulse }) as Vital;
    openSummary([], [at("2026-12-01T05:30:00Z", 96), at("2026-12-01T04:00:00Z", 70)]);
    expect(screen.getByText("96/min")).toBeVisible();
    expect(screen.queryByText("70/min")).not.toBeInTheDocument();
  });
});
