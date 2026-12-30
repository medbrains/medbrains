import { usePermissionStore } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NhcxAdjudicationCard } from "@/components/Nhcx/NhcxAdjudicationCard";
import { NhcxSlaBreaches } from "@/components/Nhcx/NhcxSlaBreaches";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";
import { PayerSplitPanel } from "./PayerSplitPanel";

const billSvc = vi.hoisted(() => ({ getPayerSplit: vi.fn(), applyPayerSplit: vi.fn() }));
const billApi = vi.hoisted(() => ({ getClaimNhcx: vi.fn() }));
const insApi = vi.hoisted(() => ({ getNhcxSla: vi.fn() }));
vi.mock("@/services/billing.service", () => ({ billingService: billSvc }));
vi.mock("@medbrains/api/modules/billing", () => ({ billingApi: billApi }));
vi.mock("@medbrains/api/modules/insurance", () => ({ insuranceApi: insApi }));
vi.mock("@/components/DocumentActions", () => ({
  DocumentActions: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

const grant = (...p: string[]) => usePermissionStore.getState().setPermissions("desk", p);
const line = Object.assign(
  { id: "l1", description: "ICU Bed", total: "12500", payer: "third_party" },
  { reason: "Covered", automatic: true },
);
const party = Object.assign(
  { kind: "scheme", name: "PM-JAY" },
  { claim_id: "cl-1", claim_status: "pre_auth_approved" },
);
const split = (over: Record<string, unknown> = {}) =>
  Object.assign(
    { invoice_id: "inv-1", third_party: party, lines: [line], third_party_gross: "12500" },
    { copay: "500", deductible: "0", third_party_net: "12000", patient_lines: "300" },
    { patient_total: "800" },
    over,
  );

beforeEach(() => {
  for (const fn of [...Object.values(billSvc), billApi.getClaimNhcx, insApi.getNhcxSla])
    fn.mockReset();
});
afterEach(() => usePermissionStore.getState().clearPermissions());

describe("Billing PayerSplitPanel and NHCX fail-closed safety", () => {
  it("fails closed with danger alert when payer split query rejects", async () => {
    billSvc.getPayerSplit.mockRejectedValue(new Error("billing offline"));
    render(<PayerSplitPanel invoiceId="inv-1" />);
    expect(await screen.findByText("The split could not be loaded")).toBeInTheDocument();
    expect(screen.getByText("billing offline")).toBeInTheDocument();
  });
  it("renders self-pay alert, activates patient priority tier, and hides insurer actions", async () => {
    billSvc.getPayerSplit.mockResolvedValue(split({ third_party: null }));
    render(<PayerSplitPanel invoiceId="inv-1" />);
    expect(await screen.findByText("Self-pay bill")).toBeInTheDocument();
    expect(screen.getByText(/Patient self-pay \(Active\)/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Insurer bill" })).not.toBeInTheDocument();
  });
  it("formats INR totals, highlights active scheme tier, and enforces RBAC on claim write", async () => {
    billSvc.getPayerSplit.mockResolvedValue(split());
    billSvc.applyPayerSplit.mockResolvedValue(split());
    const { unmount } = render(<PayerSplitPanel invoiceId="inv-1" />);
    expect(await screen.findByText("Claim pre auth approved")).toBeInTheDocument();
    expect(screen.getByText(/Government scheme.*\(Active\)/)).toBeInTheDocument();
    expect(screen.getAllByText(/12,500\.00/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Write to claim" })).not.toBeInTheDocument();
    unmount();
    grant(P.BILLING.PAYER_SPLIT.MANAGE);
    const user = userEvent.setup();
    render(<PayerSplitPanel invoiceId="inv-1" />);
    await user.click(await screen.findByRole("button", { name: "Write to claim" }));
    await waitFor(() => expect(billSvc.applyPayerSplit).toHaveBeenCalledWith("inv-1"));
  });
  it("surfaces danger alert when applyPayerSplit mutation fails", async () => {
    grant(P.BILLING.PAYER_SPLIT.MANAGE);
    billSvc.getPayerSplit.mockResolvedValue(split());
    billSvc.applyPayerSplit.mockRejectedValue(new Error("claim locked"));
    const user = userEvent.setup();
    render(<PayerSplitPanel invoiceId="inv-1" />);
    await user.click(await screen.findByRole("button", { name: "Write to claim" }));
    expect(await screen.findByText("Not done")).toBeInTheDocument();
    expect(screen.getByText("claim locked")).toBeInTheDocument();
  });
  it("hides NhcxSlaBreaches without view permission and fails closed on API outage", async () => {
    const { unmount } = render(<NhcxSlaBreaches />);
    expect(insApi.getNhcxSla).not.toHaveBeenCalled();
    unmount();
    grant(P.INSURANCE.NHCX.VIEW);
    insApi.getNhcxSla.mockRejectedValue(new Error("502 gateway"));
    render(<NhcxSlaBreaches />);
    expect(await screen.findByText("Could not load the turnaround")).toBeInTheDocument();
  });
  it("renders NhcxSlaBreaches counts, open query label, and unnamed payer fallback", async () => {
    grant(P.INSURANCE.NHCX.VIEW);
    const sla = { limit_minutes: 60, elapsed_minutes: 95, state: "breached" };
    const row = Object.assign(
      { prior_auth_id: "pa-1", pa_number: "PA-99", open_queries: 2, sla },
      { payer_code: null, payer_name: null },
    );
    insApi.getNhcxSla.mockResolvedValue({
      by_payer: [{ payer_code: null, payer_name: null, total: 3, breached: 1, running: 1 }],
      rows: [row],
    });
    render(<NhcxSlaBreaches />);
    expect(await screen.findByText(/PA-99 · Not sent through NHCX · 2 open/)).toBeInTheDocument();
  });
  it("hides NhcxAdjudicationCard without view permission and fails closed on outage", async () => {
    const { unmount } = render(<NhcxAdjudicationCard claimId="cl-1" />);
    expect(billApi.getClaimNhcx).not.toHaveBeenCalled();
    unmount();
    grant(P.INSURANCE.NHCX.VIEW);
    billApi.getClaimNhcx.mockRejectedValue(new Error("down"));
    render(<NhcxAdjudicationCard claimId="cl-1" />);
    expect(await screen.findByText("Could not load the payer's adjudication")).toBeInTheDocument();
  });
  it("shows pending payer decision on NhcxAdjudicationCard when items lack a verdict", async () => {
    grant(P.INSURANCE.NHCX.VIEW);
    const items = [{ sequence: 1, description: "ICU Day 1", net: "5000" }];
    const payload = Object.assign(
      { pre_auth_ref: "PA-1", claim_items: items, adjudication: null },
      { attachments: null, tasks: [] },
    );
    billApi.getClaimNhcx.mockResolvedValue(payload);
    render(<NhcxAdjudicationCard claimId="cl-1" />);
    expect(await screen.findByText(/no decision yet/)).toBeInTheDocument();
    expect(screen.getByText("ICU Day 1")).toBeInTheDocument();
  });
});
