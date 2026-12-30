import {
  isoDay,
  isPatient,
  type PatientRegistrationFormInput,
  patientRegistrationFormSchema,
} from "@medbrains/schemas";
import { usePermissionStore } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { estimateDobFromAge } from "@/forms/patientRegistration.form";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";

const none = () => Promise.resolve([]);
const getPatient = vi.fn();
vi.mock("@/services/patients.service", () => ({
  patientsService: Object.assign(
    { getPatient: (...a: unknown[]) => getPatient(...a), updatePatient: vi.fn() },
    { listDepartments: none, listDoctors: none, listCamps: none, listFacilities: none },
  ),
}));
vi.mock("@/services/tenantSettings.service", () => ({
  tenantSettingsService: { getTenant: () => Promise.resolve(null), geoCountries: none },
}));
vi.mock("@/services/lookups.service", () => ({ lookupsService: { listPharmacyCatalog: none } }));

const { PatientRegisterForm } = await import("./PatientRegisterForm");
const { PatientEditPage } = await import("@/pages/patient-edit");

const UUID = "00000000-0000-4000-8000-000000000001";
const BASE = Object.assign(
  { first_name: "Lakshmi", last_name: "Narayanan", gender: "female" },
  { phone: "9876543210", age_years: 42, allergy_status: "not_asked_yet" as const },
);
const parse = (over: Partial<PatientRegistrationFormInput> = {}) =>
  patientRegistrationFormSchema.safeParse({ ...BASE, ...over });
const ok = (over: Partial<PatientRegistrationFormInput> = {}) => parse(over).success;

afterEach(() => {
  getPatient.mockReset();
  usePermissionStore.getState().clearPermissions();
});

describe("Patient registration backward compatibility and validation bounds (MB-289)", () => {
  it("accepts legacy UHID formats in schema and isPatient while rejecting blank UHID", () => {
    const base = Object.assign(
      { id: UUID, tenant_id: UUID, first_name: "A", last_name: "B", date_of_birth: "1990-01-01" },
      { gender: "female", phone: "9876543210", address: {}, category: "general", attributes: {} },
      { is_active: true, created_at: "2025-01-01T00:00:00Z", updated_at: "2025-01-01T00:00:00Z" },
    );
    for (const uhid of ["2021/OPD/0042", "MRN-99", "HOSP_00001", "UHID-2024-000123"]) {
      expect(ok({ uhid }) && isPatient({ ...base, uhid })).toBe(true);
    }
    expect(isPatient({ ...base, uhid: "" })).toBe(false);
  });
  it("validates a minimal 2025 record and still enforces allergy_status", () => {
    expect(ok()).toBe(true);
    expect(ok({ allergy_status: undefined })).toBe(false);
  });
  it("completes edit-mode wizard for returning patient without optional ABHA/DPDP fields", async () => {
    const [onSubmit, user] = [vi.fn(), userEvent.setup()];
    const props = Object.assign(
      { mode: "edit" as const, patientId: UUID, submitLabel: "Save changes" },
      { initialValues: { ...BASE, phone: "+91 9876543210", date_of_birth: "1984-05-12" } },
      { onSubmit, onCancel: vi.fn() },
    );
    render(<PatientRegisterForm {...props} />);
    for (let i = 0; i < 4; i += 1) await user.click(screen.getByTestId("btn-next"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ first_name: "Lakshmi", gender: "female" });
  }, 15_000);
  it("refuses PatientEditPage cleanly without patients.view instead of fetching", () => {
    usePermissionStore.getState().setPermissions("clerk", [P.PATIENTS.UPDATE]);
    render(
      <Routes>
        <Route path="/patients/:id/edit" element={<PatientEditPage />} />
        <Route path="/forbidden" element={<p>Forbidden</p>} />
      </Routes>,
      { initialEntries: [`/patients/${UUID}/edit`] },
    );
    expect(screen.getByText(/do not have permission to read this patient/i)).toBeInTheDocument();
    expect(getPatient).not.toHaveBeenCalled();
  });
  it("enforces phone 10..15 digits, character shape, and has_no_phone override", () => {
    expect(ok({ phone: "+91 98765 43210" }) && ok({ phone: "+1-234-567-8901234" })).toBe(true);
    expect(ok({ phone: "987654321" }) || ok({ phone: "1234567890123456" })).toBe(false);
    expect(ok({ phone: "98765abcde" }) || ok({ phone: "", has_no_phone: false })).toBe(false);
    expect(ok({ phone: "", has_no_phone: true })).toBe(true);
  });
  it("allows emergency unknown-patient intake without name, DOB, or phone", () => {
    const u = { first_name: "", last_name: "", gender: "unknown", phone: "", age_years: undefined };
    expect(ok({ ...u, is_unknown_patient: true })).toBe(true);
  });
  it("enforces age 0..125 integer bounds, DOB/age presence, and local isoDay", () => {
    expect(ok({ age_years: 0 }) && ok({ age_years: 125 })).toBe(true);
    expect(ok({ age_years: -1 }) || ok({ age_years: 126 }) || ok({ age_years: 30.5 })).toBe(false);
    expect(ok({ age_years: undefined, date_of_birth: null })).toBe(false);
    expect(isoDay(new Date(2026, 0, 5, 0, 15, 0))).toBe("2026-01-05");
    expect(estimateDobFromAge(30).getFullYear()).toBe(new Date().getFullYear() - 30);
  });
  it("fails closed on DPDP consent purposes without privacy notice", () => {
    const bad = parse({ privacy_purposes: ["abdm_linking"], privacy_notice_given: false });
    expect(bad.success).toBe(false);
    if (!bad.success)
      expect(bad.error.issues.some((i) => i.path.includes("privacy_notice_given"))).toBe(true);
    expect(ok({ privacy_purposes: ["abdm_linking"], privacy_notice_given: true })).toBe(true);
  });
  it("validates optional ABHA (14 digits), Aadhaar (12 digits), and 100-char name limits", () => {
    expect(ok({ abha_number: "12-3456-7890-1234" }) && !ok({ abha_number: "1234567890123" })).toBe(
      true,
    );
    expect(ok({ aadhaar_number: "123456789012" }) && !ok({ aadhaar_number: "12345678901" })).toBe(
      true,
    );
    expect(ok({ first_name: "a".repeat(101) })).toBe(false);
  });
});
