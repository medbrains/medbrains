import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";

const patients = vi.hoisted(() => ({ getPatientContext: vi.fn() }));
vi.mock("@/services/patients.service", () => ({ patientsService: patients }));

const { PatientContextBanner } = await import("./PatientContextBanner");

describe("PatientContextBanner", () => {
  it("shows a fault when the context read fails, so no allergy chip vanishes silently", async () => {
    patients.getPatientContext.mockRejectedValue(new Error("503"));
    render(<PatientContextBanner patientId="p1" />);
    expect(
      await screen.findByText("Patient alerts couldn't load. Check allergies before prescribing"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("drops the prescribing advice on a financial screen", async () => {
    patients.getPatientContext.mockRejectedValue(new Error("503"));
    render(<PatientContextBanner patientId="p1" variant="financial" />);
    expect(await screen.findByText("Patient alerts couldn't load")).toBeInTheDocument();
  });
});
