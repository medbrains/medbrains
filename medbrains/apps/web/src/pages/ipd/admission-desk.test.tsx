import { MantineProvider } from "@mantine/core";
import type { AvailableBed, WardListRow } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdmissionBedPicker, filterWardsForDepartment } from "./AdmissionBedPicker";

const mockListWards = vi.fn<() => Promise<WardListRow[]>>();
const mockListAvailableBeds = vi.fn<() => Promise<AvailableBed[]>>();
vi.mock("@/services/lookups.service", () => ({
  lookupsService: {
    listWards: (...args: []) => mockListWards(...args),
    listAvailableBeds: (...args: []) => mockListAvailableBeds(...args),
  },
}));

/** Builds a compact ward fixture row for AdmissionBedPicker unit tests. */
const mkWard = (
  id: string,
  code: string,
  name: string,
  department_id: string | null,
  vacant_beds: number,
  total_beds: number,
) =>
  ({
    id,
    code,
    name,
    department_id,
    department_name: department_id ? code : null,
    ward_type: code === "CCU" ? "icu" : "general",
    total_beds,
    vacant_beds,
    gender_restriction: "any",
    is_active: true,
  }) as WardListRow;

const WARDS = [
  mkWard("ward-obg", "OBG", "Maternity Ward", "dept-obg", 3, 10),
  mkWard("ward-card", "CCU", "Cardiac ICU", "dept-card", 0, 8),
  mkWard("ward-gen", "GEN", "General Shared Ward", null, 9, 20),
];

const BEDS = [
  {
    bed_id: "bed-101",
    bed_number: "OBG-101",
    ward_id: "ward-obg",
    ward_name: "Maternity Ward",
    room_number: "101",
    bed_type: "Semi-Private",
    is_isolation: true,
  },
] as AvailableBed[];

/** Renders picker inside Mantine and a fresh non-retrying QueryClient. */
function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MantineProvider>,
  );
}

describe("AdmissionBedPicker visual ward and bed tiles", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("filters department-linked plus shared wards and supports full expansion", () => {
    const filtered = filterWardsForDepartment(WARDS, "dept-obg", false);
    expect(filtered.hasDepartmentSpecific).toBe(true);
    expect(filtered.matched.map((w) => w.id)).toEqual(["ward-obg", "ward-gen"]);
    expect(filterWardsForDepartment(WARDS, "dept-obg", true).matched).toHaveLength(3);
    expect(filterWardsForDepartment(WARDS, "dept-unknown", false).hasDepartmentSpecific).toBe(
      false,
    );
  });

  it("interconnects clicked ward cards and bed tiles back to parent admission form", async () => {
    mockListWards.mockResolvedValue(WARDS);
    mockListAvailableBeds.mockResolvedValue(BEDS);
    const [onSelectWard, onSelectBed] = [vi.fn(), vi.fn()];
    wrap(
      <AdmissionBedPicker
        departmentId="dept-obg"
        wardId=""
        bedId=""
        onSelectWard={onSelectWard}
        onSelectBed={onSelectBed}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Maternity Ward.*3\/10/i }));
    expect(onSelectWard).toHaveBeenCalledWith("ward-obg", "dept-obg");
    fireEvent.click(await screen.findByRole("button", { name: /OBG-101/i }));
    expect(onSelectBed).toHaveBeenCalledWith({
      bedId: "bed-101",
      wardId: "ward-obg",
      departmentId: "dept-obg",
    });
    fireEvent.click(screen.getByRole("button", { name: /Show all hospital wards/i }));
    expect(await screen.findByText("Cardiac ICU")).toBeTruthy();
  });

  it("renders honest error states and empty bed message when queries fail or return none", async () => {
    mockListWards.mockRejectedValue(new Error("wards offline"));
    mockListAvailableBeds.mockResolvedValue([]);
    wrap(
      <AdmissionBedPicker
        departmentId=""
        wardId="ward-card"
        bedId=""
        onSelectWard={vi.fn()}
        onSelectBed={vi.fn()}
      />,
    );
    expect(await screen.findByText("Could not load wards")).toBeTruthy();
    expect(await screen.findByText("No vacant clean beds in this ward.")).toBeTruthy();
  });
});
