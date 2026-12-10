import { usePermissionStore } from "@medbrains/stores";
import type { OpdPrescriptionPrintData } from "@medbrains/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";

const getOpdPrescriptionPrintData = vi.fn();
vi.mock("@/services/opd.service", () => ({
  opdService: {
    getOpdPrescriptionPrintData: (id: string) => getOpdPrescriptionPrintData(id),
    issuePrescriptionVerifyLink: () => Promise.resolve({ token: "tok-123" }),
  },
}));
vi.mock("@/services/branding.service", () => ({
  brandingService: {
    getBrandingMarks: () =>
      Promise.resolve({ display_name: "Hospital 2", emblem: "data:image/png;base64,AAAA" }),
    getLetterhead: () =>
      Promise.resolve({
        hospital_name: "Hospital 2",
        logo_url: null,
        address_line_1: "1 Example Road",
        address_line_2: null,
        city: "Example City",
        state: null,
        pincode: null,
        phone: "000 000 0000",
      }),
  },
}));

const { RxPrint } = await import("./RxPrint");

/** A saved prescription as the print endpoint returns it; synthetic data only. */
function saved(overrides: Partial<OpdPrescriptionPrintData> = {}) {
  return {
    patient_name: "Synthetic Patient",
    uhid: "SYN-UHID-1",
    encounter_date: "01-Dec-2026 10:15",
    doctor_name: "Dr Kavya Example",
    medications: [
      {
        drug_name: "Paracetamol 500 mg",
        generic_name: "Paracetamol",
        dose: "1 tab",
        route: "Oral",
        frequency: "1-0-1",
        duration: "3 days",
        quantity: 6,
        instructions: "After food",
        is_controlled: false,
        schedule: null,
      },
    ],
    signatures: [],
    ...overrides,
  };
}

/** Opens the preview for one encounter, as the prescription writer does. */
function openPreview(hasPadLines = false) {
  render(
    <RxPrint
      opened
      onClose={() => {}}
      encounterId="enc-1"
      hasPadLines={hasPadLines}
      patientName="Synthetic Patient"
      uhid="SYN-UHID-1"
    />,
  );
}

describe("the printed prescription", () => {
  beforeEach(() => {
    usePermissionStore.getState().setPermissions("doctor", ["dashboard.view", "branding.view"]);
    getOpdPrescriptionPrintData.mockReset();
  });

  it("carries the hospital letterhead with the Branding emblem and the visit's date", async () => {
    getOpdPrescriptionPrintData.mockResolvedValue(saved());
    openPreview();
    expect(await screen.findByRole("img", { name: "Hospital 2 logo" })).toBeInTheDocument();
    expect(screen.getByText("1 Example Road, Example City · Tel: 000 000 0000")).toBeVisible();
    expect(screen.getByText(/01-Dec-2026 10:15/)).toBeVisible();
  });

  it("gives a saved, unsigned prescription lines to sign by hand, and no dispense limit", async () => {
    getOpdPrescriptionPrintData.mockResolvedValue(saved());
    openPreview();
    expect(await screen.findByText("Doctor's signature")).toBeVisible();
    expect(screen.getByText("Date & time")).toBeVisible();
    expect(screen.getByText("Seal")).toBeVisible();
    expect(screen.queryByText(/Not signed|Signature & seal/)).not.toBeInTheDocument();
    // The pharmacist's QR is a check against the record, not a dispense limit.
    expect(await screen.findByText(/Pharmacist: scan to check these medicines/)).toBeVisible();
    expect(screen.queryByText(/one dispense/)).not.toBeInTheDocument();
  });

  it("prints nothing before the prescription is saved", async () => {
    getOpdPrescriptionPrintData.mockResolvedValue(saved({ medications: [] }));
    openPreview(true);
    expect(await screen.findByText(/No saved medicines for this visit yet/)).toBeVisible();
    expect(screen.getByText(/Lines still on the pad print after Sign & save/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Print" })).toBeDisabled();
  });

  it("strips HTML tags from advice and formats structured timing instructions", async () => {
    getOpdPrescriptionPrintData.mockResolvedValue(
      saved({
        advice: "<p>take 2 paracetamols</p>",
        follow_up_instructions: "<p>Review after 3 days</p>",
        medications: [
          {
            drug_name: "Adrenaline 1mg/mL",
            generic_name: "Epinephrine",
            dose: "1 amp",
            route: "Oral",
            frequency: "OD",
            duration: "5 days",
            quantity: 5,
            instructions: JSON.stringify({
              _v: 1,
              food_timing: "after_food",
              time_slots: ["morning"],
            }),
            is_controlled: false,
            schedule: null,
          },
        ],
      }),
    );
    openPreview();
    expect(await screen.findByText("Advice: take 2 paracetamols")).toBeVisible();
    expect(screen.getByText("Follow-up: Review after 3 days")).toBeVisible();
    expect(screen.getByText(/After food/i)).toBeVisible();
    expect(screen.queryByText(/"_v"/)).not.toBeInTheDocument();
    expect(screen.queryByText(/<p>/)).not.toBeInTheDocument();
  });
});
