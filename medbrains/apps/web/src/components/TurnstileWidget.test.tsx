import { ApiError } from "@medbrains/api";
import { publicApi } from "@medbrains/api/modules/public";
import { waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";
import { useTurnstile } from "./TurnstileWidget";

vi.mock("@medbrains/api/modules/public", () => ({
  publicApi: {
    getTurnstileConfig: vi.fn(),
  },
}));

/** Harness component exposing `useTurnstile` readiness and rendered widget for assertions. */
function TurnstileHarness() {
  const { ready, sitekey, widget } = useTurnstile("his_login");
  return (
    <div>
      <span data-testid="ready">{String(ready)}</span>
      <span data-testid="sitekey">{sitekey ?? "none"}</span>
      {widget}
    </div>
  );
}

describe("useTurnstile", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("treats 404 from /public/turnstile-config as disabled so login stays ready", async () => {
    vi.mocked(publicApi.getTurnstileConfig).mockRejectedValueOnce(
      new ApiError("not found", 404, { error: "not found" }),
    );

    render(<TurnstileHarness />);

    await waitFor(() => {
      expect(screen.getByTestId("ready").textContent).toBe("true");
    });
    expect(screen.getByTestId("sitekey").textContent).toBe("none");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps login blocked and shows an alert on non-404 server errors", async () => {
    vi.mocked(publicApi.getTurnstileConfig).mockRejectedValue(
      new ApiError("service unavailable", 503),
    );

    render(<TurnstileHarness />);

    await waitFor(
      () => {
        expect(screen.getByRole("alert").textContent).toContain(
          "Human verification check could not be reached",
        );
      },
      { timeout: 3000 },
    );
    expect(screen.getByTestId("ready").textContent).toBe("false");
  });
});
