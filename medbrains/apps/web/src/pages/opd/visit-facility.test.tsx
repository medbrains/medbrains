import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { toEncounterCreatedEvent } from "@/forms/opd-visit.form";
import { render, screen, waitFor } from "@/test/test-utils";
import { EncounterFacilityBadge, formatEncounterFacilityLabel } from "./opd-facility";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

const department = (id: string, name: string) => ({
  id,
  name,
  code: "GEN",
  department_type: "clinical",
  is_active: true,
});

const facility = (id: string, name: string, facility_type = "main_hospital") => ({
  id,
  name,
  facility_type,
  status: "active",
  is_active: true,
});

const listDepartments = vi.fn();
const listFacilities = vi.fn();
const createEncounter = vi.fn();

vi.mock("@/services/opd.service", () => ({
  opdService: {
    listDepartments: () => listDepartments(),
    listFacilities: () => listFacilities(),
    getLastOpdVisit: () => Promise.resolve(null),
    createEncounter: (req: unknown) => createEncounter(req),
  },
}));
vi.mock("@/services/camp.service", () => ({
  campService: { listCamps: () => Promise.resolve([]) },
}));
vi.mock("@/services/ipd.service", () => ({
  ipdService: { listAdmissions: () => Promise.resolve({ admissions: [] }) },
}));
vi.mock("@/components", () => ({
  DoctorSearchSelect: () => null,
  PatientSearchSelect: () => null,
  useClinicalEmit: () => vi.fn(),
}));
vi.mock("@/components/payments/collect/use-collect-at-checkin", () => ({
  useCollectAtCheckIn: () => vi.fn(),
}));

const { OpdVisitForm } = await import("./visit-form");

describe("OPD visit facility picker & label (MB-205 PR 4b)", () => {
  beforeEach(() => {
    listDepartments.mockReset();
    listFacilities.mockReset();
    createEncounter.mockReset();
    listDepartments.mockResolvedValue([department("d-gen", "General")]);
  });

  it("hides the facility picker for single-facility tenants and auto-submits the sole facility", async () => {
    listFacilities.mockResolvedValue([facility("f-main", "Rishi Main Campus")]);
    createEncounter.mockReturnValue(new Promise(() => {}));

    render(<OpdVisitForm initialPatientId="p-1" onCancel={vi.fn()} onCreated={vi.fn()} />);

    await waitFor(() => expect(listFacilities).toHaveBeenCalled());
    expect(screen.queryByRole("combobox", { name: /^Facility/ })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Create Visit" }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalled());
    expect(createEncounter.mock.calls[0][0]).toMatchObject({
      department_id: "d-gen",
      facility_id: "f-main",
    });
  });

  it("shows the facility picker for multi-facility tenants and submits the selected facility", async () => {
    const user = userEvent.setup();
    listFacilities.mockResolvedValue([
      facility("f-main", "Rishi Main Campus"),
      facility("f-annex", "Rishi Eye Annex", "eye_hospital"),
    ]);
    createEncounter.mockReturnValue(new Promise(() => {}));

    render(<OpdVisitForm initialPatientId="p-1" onCancel={vi.fn()} onCreated={vi.fn()} />);

    const picker = await screen.findByRole("combobox", { name: /^Facility/ });
    await user.click(picker);
    await user.click(await screen.findByText("Rishi Eye Annex"));
    await user.click(screen.getByRole("button", { name: "Create Visit" }));

    await waitFor(() => expect(createEncounter).toHaveBeenCalled());
    expect(createEncounter.mock.calls[0][0]).toMatchObject({
      department_id: "d-gen",
      facility_id: "f-annex",
    });
  });

  it("exempts emergency visits from the facility picker so emergency intake is never slowed", async () => {
    const user = userEvent.setup();
    listFacilities.mockResolvedValue([
      facility("f-main", "Rishi Main Campus"),
      facility("f-annex", "Rishi Eye Annex", "eye_hospital"),
    ]);
    createEncounter.mockReturnValue(new Promise(() => {}));

    render(<OpdVisitForm initialPatientId="p-1" onCancel={vi.fn()} onCreated={vi.fn()} />);

    expect(await screen.findByRole("combobox", { name: /^Facility/ })).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: /^Visit Type/ }));
    await user.click(await screen.findByText("Emergency walk-in"));

    await waitFor(() =>
      expect(screen.queryByRole("combobox", { name: /^Facility/ })).not.toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Create Visit" }));
    await waitFor(() => expect(createEncounter).toHaveBeenCalled());
    expect(createEncounter.mock.calls[0][0]).toMatchObject({
      department_id: "d-gen",
      visit_type: "emergency",
      facility_id: undefined,
    });
  });

  it("formats encounter facility name or 'Facility not recorded' when absent", () => {
    const names = new Map([["f-main", "Rishi Main Campus"]]);
    expect(formatEncounterFacilityLabel("f-main", names)).toBe("Rishi Main Campus");
    expect(formatEncounterFacilityLabel(null, names)).toBe("Facility not recorded");
    expect(formatEncounterFacilityLabel(undefined, names)).toBe("Facility not recorded");
    expect(formatEncounterFacilityLabel("f-deleted", names)).toBe("Facility not recorded");
  });

  it("surfaces a facility load error and renders EncounterFacilityBadge for known and unset facilities", async () => {
    listFacilities.mockRejectedValue(new Error("network down"));
    render(<OpdVisitForm initialPatientId="p-1" onCancel={vi.fn()} onCreated={vi.fn()} />);
    expect(await screen.findByText(/Facilities could not be loaded/i)).toBeInTheDocument();

    listFacilities.mockResolvedValue([facility("f-main", "Rishi Main Campus")]);
    render(
      <>
        <EncounterFacilityBadge facilityId="f-main" />
        <EncounterFacilityBadge facilityId={null} />
      </>,
    );
    expect(await screen.findByText("Rishi Main Campus")).toBeInTheDocument();
    expect(screen.getByText("Facility not recorded")).toBeInTheDocument();

    const evt = toEncounterCreatedEvent({
      encounter: {
        id: "enc-1",
        patient_id: "p-1",
        department_id: "d-gen",
        doctor_id: "doc-1",
        visit_type: "walk_in",
      },
      queue: { id: "q-1", token_number: "OP-001" },
    } as Parameters<typeof toEncounterCreatedEvent>[0]);
    expect(evt).toMatchObject({ encounter_id: "enc-1", token_number: "OP-001" });
  });
});
