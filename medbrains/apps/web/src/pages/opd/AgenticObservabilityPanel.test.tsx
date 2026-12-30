import { MantineProvider } from "@mantine/core";
import type { AgenticObservabilitySummary } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgenticObservabilityPanel, outcomeBadgeTone } from "./AgenticObservabilityPanel";

const mockGetObservability = vi.fn<() => Promise<AgenticObservabilitySummary>>();
vi.mock("@/services/opd.service", () => ({
  opdService: { getAgenticObservability: () => mockGetObservability() },
}));

const EMPTY: AgenticObservabilitySummary = {
  total_runs: 0,
  auto_applied: 0,
  hitl_drafted: 0,
  hitl_approved: 0,
  hitl_rejected: 0,
  statutory_blocked: 0,
  failed: 0,
  p95_latency_ms: 0,
  total_tokens: 0,
  by_module: [],
  recent_traces: [],
};

/** Renders UI inside Mantine and a fresh non-retrying QueryClient. */
function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MantineProvider>,
  );
}

describe("AgenticObservabilityPanel", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("maps run outcomes to semantic Carbon badge tones", () => {
    expect(
      (
        [
          "AutoApplied",
          "HitlApproved",
          "HitlDrafted",
          "StatutoryBlocked",
          "Failed",
          "HitlRejected",
        ] as const
      ).map(outcomeBadgeTone),
    ).toEqual(["success", "success", "primary", "danger", "danger", "warning"]);
  });

  it("renders summary KPIs and recent hash-chained traces", async () => {
    mockGetObservability.mockResolvedValue({
      ...EMPTY,
      total_runs: 14,
      auto_applied: 8,
      hitl_drafted: 3,
      hitl_approved: 2,
      statutory_blocked: 1,
      p95_latency_ms: 42,
      total_tokens: 1200,
      recent_traces: [
        {
          id: "tr-1",
          created_at: "2026-12-21T08:00:00Z",
          record: {
            module_key: "opd_lifecycle",
            action: "opd.lifecycle.evaluate",
            autonomy_mode: "DraftAndConfirm",
            outcome: "StatutoryBlocked",
            statutory_lock: "CriticalLabValue",
            model_provider: "deterministic_rust",
            latency_ms: 12,
            input_tokens: 0,
            output_tokens: 0,
            rationale: "Blocked auto-close due to critical K+ alert",
          },
        },
      ],
    });
    wrap(<AgenticObservabilityPanel enabled />);
    expect(await screen.findByText("42 ms")).toBeTruthy();
    expect([screen.getByText("8 / 5"), screen.getByText("CriticalLabValue")]).toHaveLength(2);
  });

  it("renders honest error alert with Retry and empty state copy", async () => {
    mockGetObservability.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(EMPTY);
    wrap(<AgenticObservabilityPanel enabled />);
    expect(await screen.findByText("Could not load AI activity log")).toBeTruthy();
    fireEvent.click(screen.getByText("Retry"));
    expect(
      await screen.findByText("No agentic evaluations recorded yet for this hospital."),
    ).toBeTruthy();
  });
});
