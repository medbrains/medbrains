import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";

// A reading taken at 09:42 and entered later: its row must say when it was taken.
const reading = {
  id: "v1",
  encounter_id: "e1",
  recorded_at: "2026-12-03T04:12:00Z",
  created_at: "2026-12-03T06:30:00Z",
  temperature: "38.6",
  pulse: 104,
};
vi.mock("@/hooks/useVitalsSource", () => ({
  useVitalsSource: () => ({ records: [reading], append: vi.fn(), unsyncedOps: 0 }),
}));
vi.mock("@/services/opd.service", () => ({
  opdService: { listPatientVitalsHistory: () => Promise.resolve([]) },
}));

const { VitalsTab } = await import("./vitals");
const { formatDateTime } = await import("@/lib/date-utils");

describe("VitalsTab", () => {
  it("dates each reading by when it was taken, not when it was entered", () => {
    render(<VitalsTab encounterId="e1" patientId="p1" canUpdate={false} />);
    expect(screen.getByText(formatDateTime(reading.recorded_at))).toBeInTheDocument();
    expect(screen.queryByText(formatDateTime(reading.created_at))).not.toBeInTheDocument();
    expect(screen.queryByText("Invalid Date")).not.toBeInTheDocument();
  });

  it("says a dash, never Invalid Date, for a reading with no usable time", () => {
    reading.recorded_at = "";
    render(<VitalsTab encounterId="e1" patientId="p1" canUpdate={false} />);
    expect(screen.queryByText("Invalid Date")).not.toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});
