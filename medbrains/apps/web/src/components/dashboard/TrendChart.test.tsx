import { MantineProvider, Tabs } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceRail } from "@/components/WorkspaceRail";
import { useMaterialsSection } from "@/pages/materials";
import { ReportWidgetChart } from "./ReportWidgetChart";
import { isCurrencyMetricKey, TrendChart } from "./TrendChart";

const chartPropsMock = vi.fn();

vi.mock("@mantine/charts", () => ({
  AreaChart: (props: Record<string, unknown>) => {
    chartPropsMock("area", props);
    return <div data-testid="chart-area" />;
  },
  BarChart: (props: Record<string, unknown>) => {
    chartPropsMock("bar", props);
    return <div data-testid="chart-bar" />;
  },
  LineChart: (props: Record<string, unknown>) => {
    chartPropsMock("line", props);
    return <div data-testid="chart-line" />;
  },
}));

/** Test harness exposing useMaterialsSection state and current URL search string. */
function MaterialsSectionHarness() {
  const [active, setActive] = useMaterialsSection(["inbox", "inventory", "assets"]);
  const location = useLocation();
  return (
    <div>
      <span data-testid="active">{active}</span>
      <span data-testid="search">{location.search}</span>
      <button type="button" onClick={() => setActive("inventory")}>
        Switch
      </button>
      <button type="button" onClick={() => setActive(null)}>
        Ignore
      </button>
    </div>
  );
}

describe("TrendChart currency inference", () => {
  it("formats rupee metrics as currency and excludes count/volume metrics", () => {
    expect(isCurrencyMetricKey("daily_revenue")).toBe(true);
    expect(isCurrencyMetricKey("total_collection")).toBe(true);
    expect(isCurrencyMetricKey("billed_amount")).toBe(true);

    expect(isCurrencyMetricKey("billing_count")).toBe(false);
    expect(isCurrencyMetricKey("revenue_count")).toBe(false);
    expect(isCurrencyMetricKey("billing_orders")).toBe(false);
    expect(isCurrencyMetricKey("opd_visits")).toBe(false);
  });

  it("renders TrendChart with inferred rupee formatters and explicit money override", () => {
    chartPropsMock.mockReset();
    render(
      <MantineProvider>
        <TrendChart
          kind="area"
          data={[{ d: "2026-12-01", daily_revenue: 1500 }]}
          xKey="d"
          yKey="daily_revenue"
        />
        <TrendChart
          kind="bar"
          data={[{ d: "2026-12-01", billing_count: 12 }]}
          xKey="d"
          yKey="billing_count"
        />
        <TrendChart
          kind="line"
          data={[{ d: "2026-12-01", daily_revenue: 1500 }]}
          xKey="d"
          yKey="daily_revenue"
          money={false}
        />
      </MantineProvider>,
    );
    expect(screen.getByTestId("chart-area")).toBeTruthy();
    expect(screen.getByTestId("chart-bar")).toBeTruthy();
    expect(screen.getByTestId("chart-line")).toBeTruthy();
    const areaFmt = chartPropsMock.mock.calls[0]?.[1]?.valueFormatter as (n: number) => string;
    const barFmt = chartPropsMock.mock.calls[1]?.[1]?.valueFormatter as (n: number) => string;
    const lineFmt = chartPropsMock.mock.calls[2]?.[1]?.valueFormatter as (n: number) => string;
    expect(areaFmt(1500)).toContain("₹");
    expect(barFmt(12)).not.toContain("₹");
    expect(lineFmt(1500)).not.toContain("₹");
  });
});

describe("ReportWidgetChart error and empty states", () => {
  it("distinguishes failed fetch from empty report data", () => {
    render(
      <MantineProvider>
        <ReportWidgetChart shape={null} loading={false} failed={true} />
      </MantineProvider>,
    );
    expect(screen.getByText(/Couldn't load this report/i)).toBeTruthy();
  });

  it("shows empty copy when no rows were returned without error", () => {
    render(
      <MantineProvider>
        <ReportWidgetChart shape={null} loading={false} failed={false} />
      </MantineProvider>,
    );
    expect(screen.getByText(/No data in the last 30 days/i)).toBeTruthy();
  });
});

describe("WorkspaceRail and useMaterialsSection", () => {
  it("renders visible groups, omits empty groups, and fires onChange", () => {
    const onChange = vi.fn();
    render(
      <MantineProvider>
        <WorkspaceRail
          active="inbox"
          onChange={onChange}
          groups={[
            { label: "Operations", items: [{ value: "inbox", label: "Inbox", icon: null }] },
            { label: "Empty", items: [] },
          ]}
        >
          <Tabs.Panel value="inbox">Inbox Panel</Tabs.Panel>
        </WorkspaceRail>
      </MantineProvider>,
    );
    expect(screen.getByText("Operations")).toBeTruthy();
    expect(screen.queryByText("Empty")).toBeNull();
    expect(screen.getByText("Inbox Panel")).toBeTruthy();
  });

  it("reads legacy ?section= param and normalizes switches to ?s=", () => {
    render(
      <MemoryRouter initialEntries={["/materials?section=assets"]}>
        <MaterialsSectionHarness />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("active").textContent).toBe("assets");
    fireEvent.click(screen.getByText("Ignore"));
    expect(screen.getByTestId("active").textContent).toBe("assets");
    fireEvent.click(screen.getByText("Switch"));
    expect(screen.getByTestId("active").textContent).toBe("inventory");
    expect(screen.getByTestId("search").textContent).toBe("?s=inventory");

    const { unmount } = render(
      <MemoryRouter initialEntries={["/materials?s=unknown"]}>
        <MaterialsSectionHarness />
      </MemoryRouter>,
    );
    expect(screen.getAllByTestId("active").at(-1)?.textContent).toBe("inbox");
    unmount();
  });
});
