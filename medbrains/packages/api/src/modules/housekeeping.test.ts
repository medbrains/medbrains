import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);
vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
vi.stubGlobal("document", { cookie: "" });

import { api, setApiBase } from "../index.js";

beforeEach(() => {
  mockFetch.mockReset();
  setApiBase("/api");
});

describe("getBmwSchedule", () => {
  it("reads the server's { schedule } envelope (Sentry MEDBRAINS-8)", async () => {
    const row = { waste_category: "yellow", total_records: 2 };
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ schedule: [row] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    expect(await api.getBmwSchedule()).toEqual({ schedule: [row] });
    expect(mockFetch.mock.calls[0][0].split("?")[0]).toBe("/api/housekeeping/bmw/schedule");
  });
});
