import type { PatientContext } from "@medbrains/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";

const patients = vi.hoisted(() => ({ getPatientContext: vi.fn() }));
vi.mock("@/services/patients.service", () => ({ patientsService: patients }));

const { PatientSafetyStrip } = await import("./PatientSafetyStrip");

const context = (over: Partial<PatientContext>): PatientContext =>
  ({
    patient_id: "p1",
    uhid: "UH-1",
    full_name: "Lakshmi Devi",
    age_years: 58,
    gender: "female",
    no_known_allergies: false,
    drug_allergies: [],
    known_allergies: [],
    last_vitals: null,
    is_medico_legal: false,
    mlc_number: null,
    is_vip: false,
    is_unknown_patient: false,
    is_deceased: false,
    pending_consents: [],
    outstanding_balance: "0",
    ...over,
  }) as PatientContext;

describe("PatientSafetyStrip", () => {
  afterEach(() => vi.restoreAllMocks());

  it("names each allergy with its severity, not a count", async () => {
    patients.getPatientContext.mockResolvedValue(
      context({
        known_allergies: [
          { substance: "Penicillin", allergy_type: "drug", severity: "severe", reaction: "rash" },
        ],
        drug_allergies: ["penicillin", "Sulfa"],
      }),
    );
    render(<PatientSafetyStrip patientId="p1" />);
    expect(await screen.findByText("Penicillin — severe (rash)")).toBeInTheDocument();
    // A desk tag the coded list already names shows once; an uncoded one says so.
    expect(screen.getByText("Sulfa — severity not recorded")).toBeInTheDocument();
    expect(screen.queryByText(/drug allerg/i)).not.toBeInTheDocument();
  });

  it("nags in amber when nobody has asked about allergies", async () => {
    patients.getPatientContext.mockResolvedValue(context({}));
    render(<PatientSafetyStrip patientId="p1" />);
    const notAsked = await screen.findByText("Allergy status not asked");
    expect(notAsked.closest("[data-color]")).toHaveAttribute("data-color", "warning");
    expect(screen.queryByText("No known allergies")).not.toBeInTheDocument();
  });

  it("keeps allergies and MLC on screen when the consent part is malformed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    patients.getPatientContext.mockResolvedValue(
      context({
        no_known_allergies: true,
        is_medico_legal: true,
        mlc_number: "MLC-0042",
        pending_consents: null as unknown as PatientContext["pending_consents"],
      }),
    );
    render(<PatientSafetyStrip patientId="p1" />);
    expect(await screen.findByText("Consent couldn't load")).toBeInTheDocument();
    expect(screen.getByText("No known allergies")).toBeInTheDocument();
    expect(screen.getByText("MLC MLC-0042")).toBeInTheDocument();
  });

  it("says the read failed rather than showing an empty strip", async () => {
    patients.getPatientContext.mockRejectedValue(new Error("503"));
    render(<PatientSafetyStrip patientId="p1" />);
    expect(
      await screen.findByText("Couldn't load safety alerts. Check allergies before prescribing"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
