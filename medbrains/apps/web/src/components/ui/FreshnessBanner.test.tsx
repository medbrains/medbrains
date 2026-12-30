import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { FreshnessBanner, WaitingOnBadge } from "./FreshnessBanner";

describe("FreshnessBanner", () => {
  it("renders nothing when query state is fresh", () => {
    render(<FreshnessBanner state="fresh" lastVerifiedAt={new Date(2026, 5, 1, 9, 5)} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows last verified snapshot HH:MM and calls onRetry when stale", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <FreshnessBanner
        state="stale"
        subject="Ward census"
        lastVerifiedAt={new Date(2026, 5, 1, 9, 5)}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByText("Stale")).toBeInTheDocument();
    expect(
      screen.getByText("Ward census: Showing last verified snapshot from 09:05"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows honest cold-outage copy instead of fake zeros when snapshot timestamp is missing or invalid", () => {
    const { rerender } = render(<FreshnessBanner state="outage" lastVerifiedAt={null} />);
    expect(screen.getByText("Offline")).toBeInTheDocument();
    expect(
      screen.getByText("Unable to verify live data — no cached snapshot available."),
    ).toBeInTheDocument();

    rerender(<FreshnessBanner state="outage" lastVerifiedAt="not-a-date" />);
    expect(
      screen.getByText("Unable to verify live data — no cached snapshot available."),
    ).toBeInTheDocument();
  });
});

describe("WaitingOnBadge", () => {
  it("stays quiet and non-interactive when count is 0", () => {
    const onClick = vi.fn();
    render(<WaitingOnBadge count={0} label="lab >30m" onClick={onClick} />);
    const quiet = screen.getByText("0 lab >30m").closest("[data-state]");
    expect(quiet).toHaveAttribute("data-state", "quiet");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("lights up as a keyboard-operable drill-down button when count > 0 and onClick is given", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <WaitingOnBadge
        count={4}
        label="lab >30m"
        tooltip="Open delayed lab queue"
        onClick={onClick}
      />,
    );
    const btn = screen.getByRole("button", { name: "4 lab >30m" });
    expect(btn).toHaveAttribute("data-state", "alert");
    await user.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders danger alert button and badge when count > 0", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(
      <WaitingOnBadge count={2} label="critical unacked" severity="danger" onClick={onClick} />,
    );
    await user.click(screen.getByRole("button", { name: "2 critical unacked" }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(<WaitingOnBadge count={2} label="critical unacked" severity="danger" />);
    const badge = screen.getByText("2 critical unacked").closest("[data-state]");
    expect(badge).toHaveAttribute("data-state", "alert");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
