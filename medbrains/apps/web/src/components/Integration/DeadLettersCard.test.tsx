import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { integrationService } from "@/services/integration.service";
import { DeadLettersCard } from "./DeadLettersCard";

vi.mock("@/services/integration.service", () => ({
  integrationService: {
    listDeadLetters: vi.fn(),
  },
}));

/** Renders DeadLettersCard with a fresh non-retrying QueryClient. */
function renderCard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <DeadLettersCard />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

describe("DeadLettersCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows empty state when there are no dead-lettered events", async () => {
    vi.mocked(integrationService.listDeadLetters).mockResolvedValue([]);
    renderCard();
    expect(await screen.findByText("No dead-lettered events.")).toBeInTheDocument();
    expect(screen.getByText("0 dead-lettered")).toBeInTheDocument();
  });

  it("renders dead-letter metadata rows without payloads", async () => {
    vi.mocked(integrationService.listDeadLetters).mockResolvedValue([
      {
        id: "dlq-1",
        original_event_id: "evt-1",
        event_type: "blood.transfusion_reaction.reported",
        attempts: 10,
        last_error: "handler timeout",
        moved_at: "2026-12-31T08:00:00Z",
      },
    ]);
    renderCard();
    expect(await screen.findByText("blood.transfusion_reaction.reported")).toBeInTheDocument();
    expect(screen.getByText("10")).toBeInTheDocument();
    expect(screen.getByText("handler timeout")).toBeInTheDocument();
    expect(screen.getByText("1 dead-lettered")).toBeInTheDocument();
  });

  it("shows an error alert instead of zero when the query fails", async () => {
    vi.mocked(integrationService.listDeadLetters).mockRejectedValue(new Error("boom"));
    renderCard();
    expect(await screen.findByText("Dead-letter events could not be loaded")).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByText("No dead-lettered events.")).not.toBeInTheDocument();
  });
});
