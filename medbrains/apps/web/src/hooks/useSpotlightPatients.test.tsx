import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatPatientSpotlightEntries,
  type SpotlightPatientSummary,
  useSpotlightPatients,
} from "./useSpotlightPatients";

const listPatients = vi.fn();
vi.mock("@/services/patients.service", () => ({
  patientsService: {
    listPatients: (...args: unknown[]) => listPatients(...args),
  },
}));

let pacedOverride: string | null = null;
vi.mock("@/hooks/usePacedQueryValue", () => ({
  usePacedQueryValue: <T,>(value: T) => (pacedOverride !== null ? pacedOverride : value),
}));

/** Build a synthetic patient fixture for spotlight unit tests. */
function makePatient(overrides: Partial<SpotlightPatientSummary> = {}): SpotlightPatientSummary {
  return {
    id: "p-1",
    uhid: "UHID-2026-0001",
    first_name: "Lakshmi",
    last_name: "Narayanan",
    phone: "9876543210",
    ...overrides,
  };
}

/** Isolated non-retrying TanStack QueryClient wrapper for hook tests. */
function QueryTestWrapper({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  listPatients.mockReset();
  pacedOverride = null;
});

describe("formatPatientSpotlightEntries", () => {
  it("formats name, UHID, phone, and direct patient route while bounding to 5 entries", () => {
    const list = Array.from({ length: 7 }, (_, i) =>
      makePatient({ id: `p-${i}`, uhid: `UHID-${i}`, first_name: `Pat${i}`, last_name: "Test" }),
    );
    const entries = formatPatientSpotlightEntries(list);
    expect(entries).toHaveLength(5);
    expect(entries[0]).toMatchObject({
      id: "patient-p-0",
      label: "Pat0 Test",
      description: "UHID-0 · 9876543210",
      path: "/patients/p-0",
      group: "Patients",
    });
  });

  it("falls back to UHID when name is blank and handles missing phone cleanly", () => {
    const entries = formatPatientSpotlightEntries([
      makePatient({ id: "p-anon", first_name: "", last_name: "", uhid: "UHID-EMER", phone: "" }),
    ]);
    expect(entries[0]).toMatchObject({
      label: "UHID-EMER",
      description: "UHID-EMER",
      path: "/patients/p-anon",
    });
  });
});

describe("useSpotlightPatients", () => {
  it("never queries when permission/module gate is disabled or query is under 2 characters", () => {
    const { result: denied } = renderHook(() => useSpotlightPatients("Lakshmi", false), {
      wrapper: QueryTestWrapper,
    });
    expect(denied.current).toEqual({ entries: [], isFetching: false, isError: false });

    const { result: short } = renderHook(() => useSpotlightPatients("a", true), {
      wrapper: QueryTestWrapper,
    });
    expect(short.current).toEqual({ entries: [], isFetching: false, isError: false });
    expect(listPatients).not.toHaveBeenCalled();
  });

  it("queries bounded top-5 patients when enabled and maps results to /patients/:id", async () => {
    listPatients.mockResolvedValueOnce({
      patients: [makePatient()],
      total: 1,
      page: 1,
      per_page: 5,
    });
    const { result } = renderHook(() => useSpotlightPatients("  Lakshmi ", true), {
      wrapper: QueryTestWrapper,
    });
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    expect(listPatients).toHaveBeenCalledWith({ search: "Lakshmi", per_page: 5 });
    expect(result.current.entries[0]?.path).toBe("/patients/p-1");
    expect(result.current.isError).toBe(false);
  });

  it("surfaces outage state cleanly via isError without crashing when API fails", async () => {
    listPatients.mockRejectedValueOnce(new Error("network offline"));
    const { result } = renderHook(() => useSpotlightPatients("UHID-2026", true), {
      wrapper: QueryTestWrapper,
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.entries).toEqual([]);
  });

  it("clears previous patient entries immediately when query is emptied or permission is revoked", async () => {
    listPatients.mockResolvedValueOnce({
      patients: [
        makePatient({ id: "p-9", first_name: "Arun", last_name: "Kumar", uhid: "UHID-9" }),
      ],
      total: 1,
      page: 1,
      per_page: 5,
    });
    const { result, rerender } = renderHook(
      ({ q, enabled }: { q: string; enabled: boolean }) => useSpotlightPatients(q, enabled),
      { initialProps: { q: "Arun", enabled: true }, wrapper: QueryTestWrapper },
    );
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    expect(result.current.entries[0]?.label).toBe("Arun Kumar");

    rerender({ q: "Arun", enabled: false });
    expect(result.current.entries).toEqual([]);
    expect(result.current.isFetching).toBe(false);

    rerender({ q: " ", enabled: true });
    expect(result.current.entries).toEqual([]);
  });

  it("hides previous patient entries immediately during the debounce window when query changes", async () => {
    listPatients.mockResolvedValueOnce({
      patients: [
        makePatient({ id: "p-9", first_name: "Arun", last_name: "Kumar", uhid: "UHID-9" }),
      ],
    });
    const { result, rerender } = renderHook(
      ({ q }: { q: string }) => useSpotlightPatients(q, true),
      { initialProps: { q: "Arun" }, wrapper: QueryTestWrapper },
    );
    await waitFor(() => expect(result.current.entries).toHaveLength(1));

    // Simulate user clearing or editing input while pacedTerm is still "Arun" during 200ms debounce.
    pacedOverride = "Arun";
    rerender({ q: "" });
    expect(result.current).toEqual({ entries: [], isFetching: false, isError: false });

    rerender({ q: "Priya" });
    expect(result.current).toEqual({ entries: [], isFetching: false, isError: false });
  });

  it("surfaces malformed API payloads cleanly via isError via Zod response validation", async () => {
    listPatients.mockResolvedValueOnce({ unexpected: true });
    const { result } = renderHook(() => useSpotlightPatients("UHID-BAD", true), {
      wrapper: QueryTestWrapper,
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.entries).toEqual([]);
  });
});
