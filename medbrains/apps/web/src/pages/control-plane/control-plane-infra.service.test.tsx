/** Unit test for Control Plane live infrastructure pricing client, service & hook (CP-2a.4a). */
import type { InfraEstimateRequest } from "@medbrains/api/modules/control-plane";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEstimateInfraMutation } from "./control-plane.queries";

describe("useEstimateInfraMutation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("posts sizing, region zone, providers, and currency to /control-plane/pricing/infrastructure", async () => {
    const req: InfraEstimateRequest = {
      sizing: {
        campuses: 1,
        total_beds: 50,
        icu_beds: 4,
        clinical_seats: 60,
        has_radiology_pacs: false,
        high_availability: false,
      },
      zone: "south_asia",
      providers: ["azure", "vultr_bare_metal"],
      currency_code: "USD",
      minor_unit_exponent: 2,
    };
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ sizing: {}, estimates: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const qc = new QueryClient();
    /** Wraps hook under test with an isolated TanStack QueryClientProvider. */
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useEstimateInfraMutation(), { wrapper });
    const out = await result.current.mutateAsync(req);
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/control-plane/pricing/infrastructure"),
      expect.objectContaining({ method: "POST", body: JSON.stringify(req) }),
    );
    expect(out.estimates).toEqual([]);
  });
});
