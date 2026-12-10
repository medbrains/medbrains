import type { ReviewOfSystems as ROSType } from "@medbrains/types";
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import * as rosMod from "@/components/Clinical/ReviewOfSystems";
import { DISPLAY_PREFS_STORAGE_KEY } from "@/lib/display-preferences";
import { render, screen, userEvent } from "@/test/test-utils";
import { DisplayPreferencesPanel } from "./DisplayPreferencesPanel";

function RosHarness({ initial }: { initial: ROSType }) {
  const [ros, setRos] = useState(initial);
  return <rosMod.ReviewOfSystems data={ros} canUpdate onUpdate={setRos} />;
}

describe("DisplayPreferencesPanel & ReviewOfSystems", () => {
  beforeEach(() => window.localStorage.clear());

  it("persists density, scale, motion, and contrast and resets", async () => {
    render(<DisplayPreferencesPanel />);
    for (const label of ["Compact", "125%"]) await userEvent.click(screen.getByText(label));
    await userEvent.click(screen.getByRole("switch", { name: /Reduce motion/ }));
    await userEvent.click(screen.getByRole("switch", { name: /High contrast/ }));
    const d = document.documentElement.dataset;
    expect([d.density, d.fontScale, d.reducedMotion, d.highContrast].join(":")).toBe(
      "compact:125:true:true",
    );
    expect(window.localStorage.getItem(DISPLAY_PREFS_STORAGE_KEY)).toContain('"compact"');
    await userEvent.click(screen.getByRole("button", { name: /Reset defaults/ }));
    expect(d.density).toBe("comfortable");
  });

  it("fills untouched ROS systems without overwriting edits and supports undo", async () => {
    const init: ROSType = {
      eyes: { abnormal: true, details: "Redness" },
      skin: { abnormal: false, details: "Rash" },
    };
    const keys = ["eyes", "skin", "ent"].map((key) => ({ key }));
    expect(rosMod.markUntouchedRosNormal(init, keys)).toEqual({
      ...init,
      ent: { abnormal: false, details: rosMod.NORMAL_ROS_NOTE },
    });
    render(<RosHarness initial={init} />);
    expect(screen.queryByRole("button", { name: "Undo fill" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mark all normal" }));
    expect(screen.getAllByText(rosMod.NORMAL_ROS_NOTE).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Undo fill" }));
    expect(screen.queryByText(rosMod.NORMAL_ROS_NOTE)).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("Redness")).toBeInTheDocument();
  });
});
