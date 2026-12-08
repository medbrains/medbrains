/** Tests for live official cloud & bare-metal infrastructure comparison panel (CP-2a.4). */
import {
  controlPlaneApi,
  type InfraEstimateResponse,
  type InfraProvider,
  type InfraSizingInput,
  type PriceSourceKind,
} from "@medbrains/api/modules/control-plane";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { InfraComparePanel } from "./infra-compare-panel";

const held = vi.hoisted(() => new Set<string>());
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

const SCALE: InfraSizingInput = {
  campuses: 1,
  total_beds: 100,
  icu_beds: 10,
  clinical_seats: 150,
  has_radiology_pacs: true,
  high_availability: true,
};
const SIZING: InfraEstimateResponse["sizing"] = {
  app_vcpu: 4,
  app_ram_gb: 16,
  app_nodes: 2,
  db_vcpu: 4,
  db_ram_gb: 16,
  db_ha_standby: true,
  block_storage_gb: 300,
  object_storage_gb: 2_000,
  backup_storage_gb: 600,
  azure_vm_sku: "Standard_D4s_v5",
  aws_instance_type: "m6i.xlarge",
  gcp_machine_type: "n2-standard-4",
};

/** Builds one provider estimate fixture row for comparison panel tests. */
function row(
  provider: InfraProvider,
  region: string,
  source: PriceSourceKind,
  monthly_total_minor: number | null,
  calculator_url: string,
): InfraEstimateResponse["estimates"][number] {
  const items =
    monthly_total_minor !== null
      ? [
          {
            category: "compute",
            provider_sku: "Standard_D4s_v5",
            description: "Azure D4s v5 Linux",
            quantity: 2,
            unit_monthly_minor: monthly_total_minor / 2,
            monthly_minor: monthly_total_minor,
          },
        ]
      : [];
  return {
    provider,
    region,
    currency_code: "USD",
    minor_unit_exponent: 2,
    source,
    fetched_at_unix: monthly_total_minor !== null ? 1_700_000_000 : null,
    calculator_url,
    sizing: SIZING,
    items,
    monthly_total_minor,
    notes: ["Official pricing source."],
  };
}

describe("InfraComparePanel", () => {
  beforeEach(() => {
    held.clear();
    vi.restoreAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("disables comparison when control_plane.pricing.quote is absent", () => {
    render(<InfraComparePanel defaultScale={SCALE} />);
    expect(screen.getByRole("button", { name: /compare live official prices/i })).toBeDisabled();
  });

  it("compares live provider prices, renders sizing badges, and surfaces errors", async () => {
    const user = userEvent.setup();
    held.add("control_plane.pricing.quote");
    const spy = vi
      .spyOn(controlPlaneApi, "estimateControlPlaneInfra")
      .mockRejectedValueOnce(new Error("upstream timeout"))
      .mockResolvedValueOnce({
        sizing: SIZING,
        estimates: [
          row("azure", "centralindia", "live_provider_api", 28_000, "https://azure.microsoft.com/"),
          row(
            "sovereign_on_prem",
            "on-prem",
            "offline_hardware_bom",
            null,
            "https://medbrains.in/os",
          ),
        ],
      });

    const liveScale: InfraSizingInput = { ...SCALE, campuses: 2, total_beds: 250 };
    render(<InfraComparePanel defaultScale={SCALE} getScale={() => liveScale} />);
    expect(screen.getByTestId("infra-scale-badge")).toHaveTextContent("100 beds");
    await user.click(screen.getByRole("button", { name: /compare live official prices/i }));
    expect(await screen.findByText(/upstream timeout/i)).toBeInTheDocument();
    expect(screen.getByTestId("infra-scale-badge")).toHaveTextContent("2 campus(es) · 250 beds");

    await user.click(screen.getByRole("button", { name: /compare live official prices/i }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Microsoft Azure")).toBeInTheDocument();
    expect(screen.getByText("USD 280.00")).toBeInTheDocument();
    expect(screen.getByText("Live API")).toBeInTheDocument();
    expect(screen.getByText("On-prem BOM")).toBeInTheDocument();
    expect(screen.getByTestId("infra-sizing-badges")).toHaveTextContent("Standard_D4s_v5");
  });

  it("updates region and currency filters and handles non-Error failures and non-HA sizing", async () => {
    const user = userEvent.setup();
    held.add("control_plane.pricing.quote");
    const nonHaScale: InfraSizingInput = {
      ...SCALE,
      has_radiology_pacs: false,
      high_availability: false,
    };
    const spy = vi
      .spyOn(controlPlaneApi, "estimateControlPlaneInfra")
      .mockRejectedValueOnce("network")
      .mockResolvedValueOnce({
        sizing: { ...SIZING, db_ha_standby: false },
        estimates: [
          row("aws", "eu-central-1", "official_calculator_link", null, "https://calculator.aws/"),
        ],
      });

    render(<InfraComparePanel defaultScale={nonHaScale} />);
    await user.click(screen.getByRole("combobox", { name: /deployment region/i }));
    await user.click(await screen.findByText(/europe/i));
    await user.click(screen.getByRole("combobox", { name: /display currency/i }));
    await user.click(await screen.findByText("EUR"));

    await user.click(screen.getByRole("button", { name: /compare live official prices/i }));
    expect(await screen.findByText(/retry lookup/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /compare live official prices/i }));
    await waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({ zone: "europe", currency_code: "EUR" }),
      ),
    );
    expect(await screen.findByRole("link", { name: /official calculator/i })).toHaveAttribute(
      "href",
      "https://calculator.aws/",
    );
  });

  it("toggles Standalone vs Scalable Cluster to recalculate HA pricing and downloads the matching deploy kit", async () => {
    const user = userEvent.setup();
    held.add("control_plane.pricing.quote");
    Object.defineProperty(URL, "createObjectURL", {
      value: vi.fn(() => "blob:kit"),
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    const spy = vi.spyOn(controlPlaneApi, "estimateControlPlaneInfra").mockResolvedValue({
      sizing: SIZING,
      estimates: [
        row("azure", "centralindia", "live_provider_api", 28_000, "https://azure.microsoft.com/"),
      ],
    });

    render(<InfraComparePanel defaultScale={SCALE} getFacilityName={() => "City Care"} />);
    await user.click(screen.getByRole("button", { name: /compare live official prices/i }));
    await waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({ sizing: expect.objectContaining({ high_availability: true }) }),
      ),
    );
    await user.click(screen.getByRole("button", { name: /download helm values\.yaml/i }));
    expect(await screen.findByText(/downloaded medbrains-helm-values\.yaml/i)).toBeInTheDocument();

    await user.click(screen.getByText("Standalone single server"));
    await waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({ sizing: expect.objectContaining({ high_availability: false }) }),
      ),
    );
    await user.click(screen.getByRole("checkbox", { name: /hardened stalwart mail/i }));
    await user.click(screen.getByRole("button", { name: /download standalone \.env/i }));
    expect(await screen.findByText(/downloaded medbrains-standalone\.env/i)).toBeInTheDocument();
  });
});
