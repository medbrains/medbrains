/** Tests for zero-friction Control Plane checkout & activation card (CP-2b.3). */
import type { PricingQuote } from "@medbrains/api/modules/control-plane";
import { paymentsApi } from "@medbrains/api/modules/payments";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { buildProFormaSummary, CheckoutActivationCard } from "./checkout-card";

const held = vi.hoisted(() => new Set<string>());
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

/** Builds a realistic calculated quote fixture for checkout tests. */
function makeQuote(currency: string, totalMinor: number): PricingQuote {
  return {
    billing_cycle: "annual",
    currency_code: currency,
    minor_unit_exponent: 2,
    items: [
      { axis: "capacity", code: "beds", quantity: 100, unit_minor: 500, amount_minor: 50_000 },
    ],
    monthly_subtotal_minor: 50_000,
    cycle_subtotal_minor: 50_000,
    discount_minor: 5_000,
    net_before_tax_minor: 45_000,
    tax_lines: [{ label: "Tax", rate_bps: 1_800, amount_minor: 8_100 }],
    total_minor: totalMinor,
  };
}

describe("CheckoutActivationCard", () => {
  beforeEach(() => {
    held.clear();
    vi.restoreAllMocks();
  });

  it("gates provider query and disables UPI QR when payment permission is absent", () => {
    const provSpy = vi.spyOn(paymentsApi, "listPaymentProviders");
    render(<CheckoutActivationCard quote={makeQuote("INR", 53_100)} />);
    expect(provSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /generate instant upi qr/i })).toBeDisabled();
  });

  it("generates INR UPI QR, resets stale QR on quote change, and builds pro-forma text", async () => {
    const user = userEvent.setup();
    held.add("billing.payments.create");
    vi.spyOn(paymentsApi, "listPaymentProviders").mockResolvedValue({
      active_provider: "razorpay",
      providers: [],
    });
    const qrSpy = vi.spyOn(paymentsApi, "generateUpiQr").mockResolvedValue({
      source: "upi_id",
      upi_uri: "upi://pay?pa=medbrains@icici&am=531",
      vpa: "medbrains@icici",
      amount: 531,
      transaction_ref: "MB-REF-901",
      transaction_id: "txn-1",
      image_url: null,
      close_by: null,
      fallback_reason: "Using hospital VPA",
    });

    const { rerender } = render(<CheckoutActivationCard quote={makeQuote("INR", 53_100)} />);
    expect(await screen.findByText(/active rail: razorpay/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /generate instant upi qr/i }));
    await waitFor(() =>
      expect(qrSpy).toHaveBeenCalledWith(expect.objectContaining({ amount: 531, live: true })),
    );
    expect(await screen.findByText("MB-REF-901")).toBeInTheDocument();
    expect(screen.getByText("medbrains@icici")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /upi payment qr code/i })).toBeInTheDocument();

    // Changing the quote clears stale QR for the older amount immediately.
    rerender(<CheckoutActivationCard quote={makeQuote("USD", 99_900)} />);
    expect(screen.queryByText("MB-REF-901")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /generate instant upi qr/i }),
    ).not.toBeInTheDocument();
    expect(buildProFormaSummary(makeQuote("USD", 99_900))).toContain("Total payable:");
  });

  it("shows QR generation failure, clipboard copy feedback, and image QR URI", async () => {
    const user = userEvent.setup();
    held.add("billing.payments.create");
    vi.spyOn(paymentsApi, "listPaymentProviders").mockResolvedValue({
      active_provider: "cashfree",
      providers: [],
    });
    const qrSpy = vi
      .spyOn(paymentsApi, "generateUpiQr")
      .mockRejectedValueOnce(new Error("gateway offline"))
      .mockResolvedValueOnce({
        source: "cashfree",
        upi_uri: "upi://pay?pa=cf@icici&am=531",
        vpa: "cf@icici",
        amount: 531,
        transaction_ref: "CF-202",
        transaction_id: "txn-2",
        image_url: "https://example.test/cf-qr.png",
        close_by: null,
        fallback_reason: null,
      });

    render(<CheckoutActivationCard quote={makeQuote("INR", 53_100)} />);
    await user.click(screen.getByRole("button", { name: /generate instant upi qr/i }));
    expect(await screen.findByText(/gateway offline/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /generate instant upi qr/i }));
    await waitFor(() => expect(qrSpy).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("CF-202")).toBeInTheDocument();
    expect(screen.getByText(/upi:\/\/pay\?pa=cf@icici/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /copy pro-forma quote/i }));
    expect(await screen.findByRole("button", { name: /pro-forma copied/i })).toBeInTheDocument();
  });
});
