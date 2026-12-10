import { beforeEach, describe, expect, it } from "vitest";
import { DISPLAY_PREFS_STORAGE_KEY } from "@/lib/display-preferences";
import { render, screen, userEvent } from "@/test/test-utils";
import { DisplayPreferencesPanel } from "./DisplayPreferencesPanel";

describe("DisplayPreferencesPanel", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-density");
    document.documentElement.removeAttribute("data-font-scale");
  });

  it("persists density, font scale, motion, and contrast attributes and resets", async () => {
    render(<DisplayPreferencesPanel />);
    await userEvent.click(screen.getByText("Compact"));
    await userEvent.click(screen.getByText("125%"));
    await userEvent.click(screen.getByRole("switch", { name: /Reduce motion/ }));
    await userEvent.click(screen.getByRole("switch", { name: /High contrast/ }));
    expect(document.documentElement.dataset).toMatchObject({
      density: "compact",
      fontScale: "125",
      reducedMotion: "true",
      highContrast: "true",
    });
    expect(window.localStorage.getItem(DISPLAY_PREFS_STORAGE_KEY)).toContain('"compact"');
    await userEvent.click(screen.getByRole("button", { name: /Reset defaults/ }));
    expect(document.documentElement.dataset.density).toBe("comfortable");
    expect(document.documentElement.dataset.fontScale).toBe("100");
  });
});
