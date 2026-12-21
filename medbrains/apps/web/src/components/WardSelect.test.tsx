import { MantineProvider } from "@mantine/core";
import type { WardListRow } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WardSelect } from "./WardSelect";

const mockListWards = vi.fn<() => Promise<WardListRow[]>>();

vi.mock("@/services/lookups.service", () => ({
  lookupsService: {
    listWards: (...args: []) => mockListWards(...args),
  },
}));

const WARDS: WardListRow[] = [
  {
    id: "w-obg",
    code: "OBG",
    name: "Maternity Ward",
    department_id: "dept-obg",
    department_name: "OBG",
    ward_type: "general",
    total_beds: 10,
    vacant_beds: 3,
    gender_restriction: "female",
    is_active: true,
  },
  {
    id: "w-card",
    code: "CCU",
    name: "Cardiac ICU",
    department_id: "dept-card",
    department_name: "Cardiology",
    ward_type: "icu",
    total_beds: 8,
    vacant_beds: 2,
    gender_restriction: "any",
    is_active: true,
  },
  {
    id: "w-shared",
    code: "GEN",
    name: "General Shared Ward",
    department_id: null,
    department_name: null,
    ward_type: "general",
    total_beds: 20,
    vacant_beds: 9,
    gender_restriction: "any",
    is_active: true,
  },
];

/** Renders WardSelect wrapped in Mantine and TanStack Query providers. */
function renderSelect(props: React.ComponentProps<typeof WardSelect>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <WardSelect {...props} />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

describe("WardSelect", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("groups department-linked and shared wards with live free bed counts", async () => {
    mockListWards.mockResolvedValue(WARDS);
    const onChange = vi.fn();
    renderSelect({ value: "", onChange, departmentId: "dept-obg" });

    const input = screen.getByPlaceholderText("Select ward...");
    fireEvent.click(input);

    expect(await screen.findByText("Maternity Ward (general) · 3/10 free")).toBeTruthy();
    expect(screen.getByText("General Shared Ward (general) · 9/20 free")).toBeTruthy();
    expect(screen.queryByText(/Cardiac ICU/)).toBeNull();
  });

  it("lists all active wards when no department is selected", async () => {
    mockListWards.mockResolvedValue(WARDS);
    const onChange = vi.fn();
    renderSelect({ value: "", onChange });

    fireEvent.click(screen.getByPlaceholderText("Select ward..."));
    expect(await screen.findByText("Cardiac ICU (icu) · 2/8 free")).toBeTruthy();
  });
});
