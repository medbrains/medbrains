import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/test-utils";
import {
  POWERED_BY_URL,
  PublicBookingFrame,
  PublicBookingPoweredBy,
} from "./PublicBookingPoweredBy";

describe("PublicBookingPoweredBy", () => {
  it("renders a secure attribution link pointing to MedBrains standalone booking", () => {
    render(<PublicBookingPoweredBy />);

    const footer = screen.getByRole("contentinfo", { name: "Platform attribution" });
    expect(footer).toBeTruthy();

    const link = screen.getByRole("link", { name: "MedBrains" });
    expect(link.getAttribute("href")).toBe(POWERED_BY_URL);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByText(/Standalone online booking & offline-first Hospital OS/i)).toBeTruthy();
  });

  it("wraps standalone booking content inside PublicBookingFrame with attribution footer", () => {
    render(
      <PublicBookingFrame>
        <span>Book Appointment</span>
      </PublicBookingFrame>,
    );

    expect(screen.getByText("Book Appointment")).toBeTruthy();
    expect(screen.getByRole("link", { name: "MedBrains" })).toBeTruthy();
  });
});
