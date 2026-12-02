import type { Patient } from "@medbrains/types";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";

/**
 * Allergies and flags live in the safety strip, not the Overview. The old
 * Allergies card read "No allergies recorded" when its own read failed, so an
 * outage looked like a fact; it must not come back.
 */
const listPatientAllergies = vi.fn();
vi.mock("@/services/patientDetail.service", () => ({
  patientDetailService: { listPatientAllergies },
}));
vi.mock("@/components/Patient/ContactConsentCard", () => ({ ContactConsentCard: () => null }));
vi.mock("@/components/Patient/DpdpConsentCard", () => ({ DpdpConsentCard: () => null }));
vi.mock("@/components/Patient/PrivacyRequestsCard", () => ({ PrivacyRequestsCard: () => null }));
vi.mock("@/components/Patient/PatientAcquisitionCard", () => ({
  PatientAcquisitionCard: () => null,
}));

const { OverviewTab } = await import("./overview-tab");

const patient = {
  id: "p1",
  uhid: "UH-1",
  first_name: "Lakshmi",
  last_name: "Devi",
  gender: "female",
  category: "general",
  financial_class: "self_pay",
  registration_type: "walk_in",
  is_medico_legal: true,
  is_deceased: false,
  is_vip: false,
  no_known_allergies: false,
  created_at: "2026-11-01T08:00:00Z",
} as unknown as Patient;

describe("OverviewTab", () => {
  it("has no Allergies or Flags card and never reads allergies itself", () => {
    render(<OverviewTab patient={patient} />);
    expect(screen.getByText("Lakshmi Devi")).toBeInTheDocument();
    expect(screen.queryByText("Allergies")).not.toBeInTheDocument();
    expect(screen.queryByText("No allergies recorded")).not.toBeInTheDocument();
    expect(screen.queryByText("Flags")).not.toBeInTheDocument();
    expect(listPatientAllergies).not.toHaveBeenCalled();
  });
});
