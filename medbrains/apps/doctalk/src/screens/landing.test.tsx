// @vitest-environment jsdom
/**
 * Tests verifying that submitting hospital details on the LandingPage
 * immediately configures the clinic workspace and transitions straight into the dashboard.
 */
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useClinicStore } from "../store/clinicStore";
import { LandingPage } from "./LandingPage";

describe("LandingPage signup-to-dashboard flow", () => {
  beforeEach(() => {
    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = MockResizeObserver;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it("updates clinic store and calls onEnterDashboard immediately on signup submit", async () => {
    const onEnterDashboard = vi.fn();
    const onOpenSignIn = vi.fn();

    render(
      <MantineProvider>
        <LandingPage
          onEnterDashboard={onEnterDashboard}
          onOpenSignIn={onOpenSignIn}
          onOpenFindDirectory={vi.fn()}
        />
      </MantineProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Clinic \/ Hospital Name/i), {
      target: { value: "Sunrise Care Clinic" },
    });
    fireEvent.change(screen.getByLabelText(/Lead Doctor \/ Admin Name/i), {
      target: { value: "Dr. Priya S." },
    });
    fireEvent.change(screen.getByLabelText(/Admin Email/i), {
      target: { value: "priya@sunrisecare.lk" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Create Clinic & Go to Dashboard/i }));

    await waitFor(() => {
      expect(onEnterDashboard).toHaveBeenCalledTimes(1);
    });
    expect(useClinicStore.getState().clinic.name).toBe("Sunrise Care Clinic");
    expect(useClinicStore.getState().clinic.doctor).toBe("Dr. Priya S.");
  });
});
