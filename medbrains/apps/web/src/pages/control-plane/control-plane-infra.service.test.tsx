/** Unit test for Control Plane live infrastructure pricing client, helpers & hook (CP-2a.4a). */
import type { InfraEstimateRequest } from "@medbrains/api/modules/control-plane";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEstimateInfraMutation } from "./control-plane.queries";
import {
  formatInfraTotal,
  INFRA_PROVIDER_IDS,
  INFRA_PROVIDER_LABELS,
  INFRA_SOURCE_META,
  isRegionZone,
  safeCalculatorUrl,
} from "./infra-compare-meta";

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

  it("validates region zones, calculator URLs, and formats infra totals", () => {
    expect(INFRA_PROVIDER_IDS).toHaveLength(6);
    expect(INFRA_PROVIDER_LABELS.azure).toBe("Microsoft Azure");
    expect(INFRA_SOURCE_META.live_provider_api[0]).toBe("Live API");
    expect(isRegionZone("south_asia")).toBe(true);
    expect(isRegionZone("mars")).toBe(false);
    expect(safeCalculatorUrl("https://calculator.aws/")).toBe("https://calculator.aws/");
    expect(safeCalculatorUrl("javascript:alert(1)")).toBeNull();
    expect(
      formatInfraTotal({
        monthly_total_minor: 28_000,
        minor_unit_exponent: 2,
        currency_code: "USD",
      }),
    ).toBe("USD 280.00");
    expect(
      formatInfraTotal({ monthly_total_minor: null, minor_unit_exponent: 2, currency_code: "USD" }),
    ).toBe("Calculator / BOM");
  });
});
