import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/test-utils";
import { Alert, type AlertTone } from "./Alert";

const TONES: AlertTone[] = ["info", "success", "warning", "danger", "neutral"];

describe("Alert", () => {
  it.each(TONES)("draws the %s tone glyph at a Carbon icon size (16px)", (tone) => {
    render(<Alert tone={tone}>Notice</Alert>);
    const glyph = screen.getByRole("alert").querySelector("svg.tabler-icon");
    expect(glyph).toHaveAttribute("width", "16");
  });
});
