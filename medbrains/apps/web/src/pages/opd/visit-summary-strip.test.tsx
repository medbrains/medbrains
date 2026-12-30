import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";

const opd = vi.hoisted(() => ({
  listPatientAllergies: vi.fn(),
  listVitals: vi.fn(),
  getVisitDigitalSummary: vi.fn(),
}));
vi.mock("@/services/opd.service", () => ({ opdService: opd }));
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: () => true,
  useHasAllPermissions: () => true,
}));

const { VisitSummaryStrip } = await import("./visit-summary-strip");

const allergy = {
  id: "a1",
  allergen_name: "Penicillin",
  severity: "life_threatening",
  is_active: true,
};
const vital = { recorded_at: "2026-12-02T10:42:00Z", temperature: "38.6", pulse: 104, spo2: 98 };
const summary = {
  diagnoses: { items: [{ description: "Type 2 diabetes" }], more: 0 },
  diagnoses_withheld: null,
  medicines: { items: [{ drug_name: "Metformin", dosage: "500 mg", frequency: "1-0-1" }], more: 2 },
};

describe("VisitSummaryStrip", () => {
  beforeEach(() => {
    opd.listPatientAllergies.mockResolvedValue([allergy]);
    opd.listVitals.mockResolvedValue([vital]);
    opd.getVisitDigitalSummary.mockResolvedValue(summary);
  });

  it("names allergies with severity, flags only abnormal vitals, lists conditions and medicines", async () => {
    render(<VisitSummaryStrip encounterId="e1" patientId="p1" />);
    expect(await screen.findByText("Penicillin · life threatening")).toBeInTheDocument();
    expect(await screen.findByText("NEWS2 2 · Low")).toBeInTheDocument();
    expect(await screen.findByText(/Temp 38\.6.* · High/)).toBeInTheDocument();
    expect(screen.getByText(/Pulse 104 bpm · High/)).toBeInTheDocument();
    expect(screen.queryByText(/SpO₂/)).not.toBeInTheDocument();
    expect(await screen.findByText("Type 2 diabetes")).toBeInTheDocument();
    expect(screen.getByText("Metformin 500 mg 1-0-1 +2 more")).toBeInTheDocument();
  });

  it("shows high-risk filled NEWS2 emergency escalation badge on critical composite vitals", async () => {
    opd.listVitals.mockResolvedValue([
      {
        recorded_at: "2026-12-02T11:00:00Z",
        respiratory_rate: 26,
        spo2: 90,
        systolic_bp: 88,
        pulse: 118,
        temperature: "39.2",
      },
    ]);
    render(<VisitSummaryStrip encounterId="e2" patientId="p1" />);
    expect(await screen.findByText("NEWS2 13 · Emergency")).toBeInTheDocument();
  });

  it("says allergies failed to load, never that there are none, and retries", async () => {
    opd.listPatientAllergies.mockRejectedValue(new Error("503"));
    render(<VisitSummaryStrip encounterId="e1" patientId="p1" />);
    expect(
      await screen.findByText("Couldn't load allergies. Check before prescribing"),
    ).toBeInTheDocument();
    expect(screen.queryByText("None recorded")).not.toBeInTheDocument();
    opd.listPatientAllergies.mockResolvedValue([allergy]);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Penicillin · life threatening")).toBeInTheDocument();
  });

  it("tells an empty allergy list apart from a failed one", async () => {
    opd.listPatientAllergies.mockResolvedValue([]);
    render(<VisitSummaryStrip encounterId="e1" patientId="p1" />);
    expect(await screen.findByText("None recorded")).toBeInTheDocument();
  });

  it("paints only through the seam and theme tokens, so dark mode follows", () => {
    const source = readFileSync(join(__dirname, "visit-summary-strip.tsx"), "utf8");
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|style=|@mantine\/core";\n.*Badge/);
  });
});
