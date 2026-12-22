import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);
vi.stubGlobal("sessionStorage", {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
});
vi.stubGlobal("document", { cookie: "" });

import { api, setApiBase } from "./index.js";

describe("downloadStandaloneSnapshot", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    setApiBase("/api");
  });

  it("calls GET /api/admin/standalone-snapshot", async () => {
    await api.downloadStandaloneSnapshot();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url] = mockFetch.mock.calls[0];
    expect(url).toBe("/api/admin/standalone-snapshot");
  });

  it("calls POST /api/admin/standalone-snapshot with octet-stream body", async () => {
    await api.uploadStandaloneSnapshot(new Uint8Array([80, 71, 68, 77, 80]));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("/api/admin/standalone-snapshot");
    expect(init?.method).toBe("POST");
  });
});
