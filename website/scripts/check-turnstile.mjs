// node scripts/check-turnstile.mjs — Turnstile script failure & render-error fallback tests.
import assert from "node:assert/strict";
import { safeMountTurnstile, turnstileSubmitAction } from "../src/lib/turnstile.js";

const slot = /** @type {any} */ ({});
assert.equal(turnstileSubmitAction({ sitekey: "", token: "", unavailable: false }), "submit");
assert.equal(turnstileSubmitAction({ sitekey: "k", token: "", unavailable: false }), "block");
assert.equal(turnstileSubmitAction({ sitekey: "k", token: "tok", unavailable: false }), "submit");
assert.equal(turnstileSubmitAction({ sitekey: "k", token: "", unavailable: true }), "fallback");

// Missing global API or render exception must report { ok: false } so Demo.astro falls back.
assert.deepEqual(safeMountTurnstile(undefined, slot, {}), { ok: false });
assert.deepEqual(
  safeMountTurnstile({ render: () => { throw new Error("blocked"); } }, slot, {}),
  { ok: false },
);
assert.deepEqual(
  safeMountTurnstile({ render: () => "w-1" }, slot, { sitekey: "k" }),
  { ok: true, widgetId: "w-1" },
);
console.log("turnstile ok");
