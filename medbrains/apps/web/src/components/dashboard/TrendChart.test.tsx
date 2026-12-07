import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReportWidgetChart } from "./ReportWidgetChart";
import { isCurrencyMetricKey } from "./TrendChart";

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
