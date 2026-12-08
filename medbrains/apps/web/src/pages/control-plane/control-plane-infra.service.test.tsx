/** Unit test for Control Plane live infrastructure pricing service & mutation hook (CP-2a.4a). */
import { controlPlaneApi, type InfraEstimateRequest } from "@medbrains/api/modules/control-plane";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useEstimateInfraMutation } from "./control-plane.queries";

describe("useEstimateInfraMutation", () => {
  it("forwards sizing, region zone, providers, and currency to controlPlaneApi", async () => {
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
    const spy = vi
      .spyOn(controlPlaneApi, "estimateControlPlaneInfra")
      .mockResolvedValue({ sizing: {} as never, estimates: [] });

    const qc = new QueryClient();
    /** Wraps hook under test with an isolated TanStack QueryClientProvider. */
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useEstimateInfraMutation(), { wrapper });
    const out = await result.current.mutateAsync(req);
    expect(spy).toHaveBeenCalledWith(req);
    expect(out.estimates).toEqual([]);
  });
});
