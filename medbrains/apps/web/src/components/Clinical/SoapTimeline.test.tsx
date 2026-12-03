import type { PatientConsultationHistoryRow } from "@medbrains/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent, within } from "@/test/test-utils";
import { SoapTimeline } from "./SoapTimeline";

const opd = vi.hoisted(() => ({ listPatientConsultations: vi.fn() }));
vi.mock("@/services/opd.service", () => ({ opdService: opd }));

const row = (id: string, date: string, soap: Partial<PatientConsultationHistoryRow>) =>
  ({
    id,
    encounter_id: `enc-${id}`,
    encounter_type: "opd",
    status: "completed",
    encounter_date: date,
    doctor_name: "Anita Rao",
    department_name: "General Medicine",
    ...soap,
  }) as PatientConsultationHistoryRow;

beforeEach(() => opd.listPatientConsultations.mockReset());

describe("Earlier notes", () => {
  it("shows each visit as a card with all four SOAP parts under full headings, newest first", async () => {
    opd.listPatientConsultations.mockResolvedValue([
      row("old", "2026-05-02T10:00:00Z", { plan: "<p>Continue</p>" }),
      row("new", "2026-11-01T10:00:00Z", {
        chief_complaint: "<p>Tired after meals</p>",
        examination: "<p>BP 136/88</p>",
        history: "<p>Type 2 diabetes</p>",
        plan: "<p>Metformin 1 g twice daily</p>",
      }),
      row("this", "2026-12-03T10:00:00Z", { encounter_id: "enc-now", plan: "<p>Today</p>" }),
    ]);
    render(<SoapTimeline patientId="p1" encounterId="enc-now" />);

    const [newest] = await screen.findAllByRole("region");
    for (const [heading, text] of [
      ["Subjective (history, complaints)", "Tired after meals"],
      ["Objective (exam, vitals)", "BP 136/88"],
      ["Assessment (diagnosis)", "Type 2 diabetes"],
      ["Plan (treatment, advice, follow-up)", "Metformin 1 g twice daily"],
    ]) {
      expect(within(newest).getByText(heading)).toBeVisible();
      expect(within(newest).getByText(text)).toBeVisible();
    }
    expect(screen.queryByText("Today")).toBeNull();
    expect(screen.getAllByText("Visit completed")).toHaveLength(2);

    const controls = screen.getAllByRole("button", { name: /visit/i });
    expect(controls[0]).toHaveTextContent(/Nov/);
    expect(controls[1]).toHaveAttribute("aria-expanded", "false");
  });

  it("says the notes failed to load, never that there are none", async () => {
    opd.listPatientConsultations.mockRejectedValue(new Error("503"));
    render(<SoapTimeline patientId="p1" encounterId="enc-now" />);

    expect(await screen.findByText("Earlier notes could not be loaded")).toBeVisible();
    expect(screen.queryByText("No earlier notes for this patient.")).toBeNull();
    opd.listPatientConsultations.mockResolvedValue([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No earlier notes for this patient.")).toBeVisible();
  });
});
