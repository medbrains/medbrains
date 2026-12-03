import { usePermissionStore } from "@medbrains/stores";
import type { OpdPrescriptionPrintData, PrintSignatureData } from "@medbrains/types";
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

const signature: PrintSignatureData = {
  signed_at: "2026-12-03T04:30:00Z",
  signer_name: "Dr Kavya Example",
  signer_registration: "SYN-0001",
  display_image_url: null,
  display_block: null,
  verify_ref: "abcdef0123456789",
  verify_url: "https://example.org/verify/abcdef",
  legal_class: "clinical",
};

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

  it("says Not signed, Draft, until signed: no hand-signature line, no dispense limit", async () => {
    getOpdPrescriptionPrintData.mockResolvedValue(saved());
    openPreview();
    expect(
      await screen.findByText(/^Not signed\. Draft: not for legal or clinical use\./),
    ).toBeVisible();
    expect(screen.queryByText(/Signature & seal/)).not.toBeInTheDocument();
    // The pharmacist's QR is a check against the record, not a dispense limit.
    expect(await screen.findByText(/Pharmacist: scan to check these medicines/)).toBeVisible();
    expect(screen.queryByText(/one dispense/)).not.toBeInTheDocument();
  });

  it("prints the signer in words with their registration number once signed", async () => {
    getOpdPrescriptionPrintData.mockResolvedValue(saved({ signatures: [signature] }));
    openPreview();
    expect(
      await screen.findByText(/^Signed in MedBrains by Dr Kavya Example, Reg\. no\. SYN-0001, /),
    ).toBeVisible();
  });

  it("prints nothing before the prescription is saved", async () => {
    getOpdPrescriptionPrintData.mockResolvedValue(saved({ medications: [] }));
    openPreview(true);
    expect(await screen.findByText(/No saved medicines for this visit yet/)).toBeVisible();
    expect(screen.getByText(/Lines still on the pad print after Sign & save/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Print" })).toBeDisabled();
  });
});
