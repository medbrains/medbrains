/**
 * Decide how the enquiry form handles submit given Turnstile state.
 * @param {{ sitekey: string, token: string, unavailable: boolean }} state
 * @returns {"submit" | "block" | "fallback"}
 */
export function turnstileSubmitAction({ sitekey, token, unavailable }) {
  if (!sitekey) return "submit";
  if (unavailable) return "fallback";
  return token ? "submit" : "block";
}

/**
 * Mount Turnstile safely; returns `{ ok: false }` if the API is missing or `render` throws.
 * @param {{ render?: (el: HTMLElement, opts: any) => string } | undefined} api
 * @param {HTMLElement} slot
 * @param {Record<string, unknown>} opts
 * @returns {{ ok: true, widgetId: string } | { ok: false }}
 */
export function safeMountTurnstile(api, slot, opts) {
  if (!api || typeof api.render !== "function") return { ok: false };
  try {
    return { ok: true, widgetId: api.render(slot, opts) };
  } catch {
    return { ok: false };
  }
}
