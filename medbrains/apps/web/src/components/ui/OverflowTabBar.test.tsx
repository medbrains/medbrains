import { Tabs } from "@mantine/core";
import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { OverflowTabBar } from "./OverflowTabBar";

const ITEMS = [
  { value: "one", label: "Tab One", group: "Primary" },
  { value: "two", label: "Tab Two", group: "Primary" },
  { value: "three", label: "Tab Three", group: "Primary" },
  { value: "four", label: "Tab Four", group: "Secondary" },
  { value: "five", label: "Tab Five", group: "Secondary" },
  { value: "six", label: "Tab Six", group: "Secondary" },
  { value: "seven", label: "Tab Seven", group: "Reference" },
  { value: "eight", label: "Tab Eight", group: "Reference" },
];

describe("OverflowTabBar", () => {
  it("folds overflowing tabs into More and calls onSelectTab when picked", async () => {
    const onSelect = vi.fn();
    render(
      <Tabs value="one" onChange={onSelect}>
        <OverflowTabBar items={ITEMS} activeTab="one" onSelectTab={onSelect} />
      </Tabs>,
    );
    expect(screen.getByRole("tab", { name: "Tab One" })).toBeInTheDocument();
    const moreBtn = screen.getByRole("button", { name: /More \(/i });
    await userEvent.click(moreBtn);
    await userEvent.click(await screen.findByText("Tab Eight"));
    expect(onSelect).toHaveBeenCalledWith("eight");
  });

  it("shows the active tab label on the More button when an overflow tab is active", () => {
    render(
      <Tabs value="eight">
        <OverflowTabBar items={ITEMS} activeTab="eight" onSelectTab={vi.fn()} />
      </Tabs>,
    );
    expect(screen.getByRole("button", { name: "Tab Eight" })).toBeInTheDocument();
  });
});
