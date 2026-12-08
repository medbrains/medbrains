/** Unit tests for the Control Plane 4-axis commercial pricing panel (CP-1d.2c). */
import { controlPlaneApi, type PricingQuote } from "@medbrains/api/modules/control-plane";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { PricingPanel } from "./pricing-panel";

const held = vi.hoisted(() => new Set<string>());
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

const MOCK_QUOTE: PricingQuote = {
  currency_code: "USD",
  minor_unit_exponent: 2,
  billing_cycle: "annual",
  items: [
    {
      axis: "base_platform",
      code: "multi_specialty_growth",
      quantity: 1,
      unit_minor: 60_000,
      amount_minor: 60_000,
    },
  ],
  monthly_subtotal_minor: 5_000,
  cycle_subtotal_minor: 60_000,
  discount_minor: 6_000,
  net_before_tax_minor: 54_000,
  tax_lines: [{ label: "standard_tax", rate_bps: 1_800, amount_minor: 9_720 }],
  total_minor: 63_720,
};

describe("PricingPanel", () => {
  beforeEach(() => {
    held.clear();
    vi.restoreAllMocks();
  });

  it("disables quote calculation without pricing permission", () => {
    render(<PricingPanel defaultBricks={[]} />);
    expect(screen.getByRole("button", { name: /calculate quote/i })).toBeDisabled();
  });

  it("calculates and displays minor-unit itemized quote and handles API errors", async () => {
    const user = userEvent.setup();
    held.add("control_plane.pricing.quote");
    const spy = vi
      .spyOn(controlPlaneApi, "calculateControlPlaneQuote")
      .mockResolvedValueOnce(MOCK_QUOTE)
      .mockRejectedValueOnce(new Error("Missing edition price"));

    render(<PricingPanel defaultBricks={["opd", "pharmacy"]} />);
    await user.click(screen.getByRole("button", { name: /calculate quote/i }));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("USD 637.20")).toBeInTheDocument();
    expect(screen.getByText("USD 60.00")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /calculate quote/i }));
    expect(await screen.findByText(/missing edition price/i)).toBeInTheDocument();
  });
});
