import { IconAmbulance } from "@tabler/icons-react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/test-utils";
import { PanelHeader } from "./PanelHeader";

describe("PanelHeader", () => {
  it("wraps a long app name instead of cutting it off (SC 1.4.12 text spacing)", () => {
    render(
      <PanelHeader
        title="Emergency / Casualty"
        icon={<IconAmbulance size={20} />}
        isExpanded
        onNavigate={() => undefined}
      />,
    );
    const heading = screen.getByRole("heading", { level: 2, name: "Emergency / Casualty" });
    expect(heading).not.toHaveAttribute("data-truncate");
  });
});
