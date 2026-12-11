import { afterEach, describe, expect, it, vi } from "vitest";
import { request, setCsrfToken } from "./client.js";

describe("request idempotencyKey header", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setCsrfToken(null);
  });

  it("sends Idempotency-Key header without forwarding idempotencyKey to fetch", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const result = await request<{ ok: boolean }>("/billing/collect", {
      method: "POST",
      body: JSON.stringify({ amount: 500 }),
      idempotencyKey: "11111111-2222-4333-8444-555555555555",
    });

    expect(result).toEqual({ ok: true });
    const init = fetchMock.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(init.idempotencyKey).toBeUndefined();
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe(
      "11111111-2222-4333-8444-555555555555",
    );
  });

  it("omits Idempotency-Key when not provided", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    await request<{ ok: boolean }>("/patients");
    const init = fetchMock.mock.calls[0]?.[1] as { headers: Record<string, string> };
    expect(init.headers["Idempotency-Key"]).toBeUndefined();
  });

  it("preserves the exact Idempotency-Key across a 401 refresh retry", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "expired" }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: "t", csrf_token: "csrf-2" }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "rcpt-1" }), { status: 200 }));

    const res = await request<{ id: string }>("/pharmacy/dispense", {
      method: "POST",
      idempotencyKey: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    });

    expect(res).toEqual({ id: "rcpt-1" });
    const retryInit = fetchMock.mock.calls[2]?.[1] as { headers: Record<string, string> };
    expect(retryInit.headers["Idempotency-Key"]).toBe("aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
  });
});
