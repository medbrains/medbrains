/**
 * DocTalk / EasyBook 1-Line Drop-In Website Plugin (https://docta.lk/easybook.js).
 *
 * Usage on any hospital website (WordPress, Wix, Webflow, custom HTML):
 *   <script src="https://docta.lk/easybook.js"
 *           data-hospital="DEFAULT"
 *           data-server="https://app.medbrains.in"
 *           data-mode="button"></script>
 */
(() => {
  const script = document.currentScript;
  if (!script) return;

  const hospital = (script.getAttribute("data-hospital") || "DEFAULT").trim();
  const rawServer = (script.getAttribute("data-server") || "https://app.medbrains.in").trim();
  const mode = (script.getAttribute("data-mode") || "button").trim().toLowerCase();
  const label = (script.getAttribute("data-label") || "Book Video / OPD").trim();

  /** Validates that the configured hospital server uses HTTPS (or localhost in dev). */
  function safeOrigin(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") return parsed.origin;
      if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") return parsed.origin;
      return null;
    } catch {
      return null;
    }
  }

  const origin = safeOrigin(rawServer);
  if (!origin) return;
  const bookingUrl = `${origin}/book/${encodeURIComponent(hospital)}?embed=1&source=doctalk`;

  /** Creates a sandboxed EasyBook iframe pointing to the hospital's public booking screen. */
  function createIframe(heightPx) {
    const iframe = document.createElement("iframe");
    iframe.src = bookingUrl;
    iframe.title = "Book appointment via DocTalk — Powered by MedBrains";
    iframe.loading = "lazy";
    iframe.allow = "camera; microphone; fullscreen";
    iframe.style.cssText = `width:100%;height:${heightPx}px;border:0;border-radius:10px;background:#ffffff;`;
    return iframe;
  }

  if (mode === "inline") {
    const host = document.createElement("div");
    host.className = "doctalk-easybook-inline";
    host.appendChild(createIframe(720));
    script.parentNode?.insertBefore(host, script.nextSibling);
    return;
  }

  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  btn.setAttribute("aria-label", `${label} — Powered by MedBrains`);
  btn.style.cssText =
    "position:fixed;right:20px;bottom:20px;z-index:2147483000;padding:12px 18px;border-radius:999px;" +
    "border:0;background:#0F62FE;color:#ffffff;font:600 14px/1 -apple-system,BlinkMacSystemFont,sans-serif;" +
    "box-shadow:0 8px 24px rgba(15,98,254,0.35);cursor:pointer;";

  let overlay = null;

  /** Closes the modal overlay and restores focus to the trigger button. */
  function closeModal() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    btn.focus();
  }

  /** Opens the accessible EasyBook booking modal overlay. */
  function openModal() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Book appointment");
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:2147483001;background:rgba(11,18,32,0.65);" +
      "display:flex;align-items:center;justify-content:center;padding:16px;";

    const sheet = document.createElement("div");
    sheet.style.cssText =
      "width:min(680px,100%);max-height:92vh;background:#ffffff;border-radius:12px;" +
      "overflow:hidden;display:flex;flex-direction:column;box-shadow:0 24px 64px rgba(0,0,0,0.35);";

    const bar = document.createElement("div");
    bar.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;padding:12px 16px;" +
      "border-bottom:1px solid #dde2ea;font:700 14px -apple-system,BlinkMacSystemFont,sans-serif;color:#0b1220;";
    const brand = document.createElement("span");
    brand.textContent = "docta.lk · ";
    const sub = document.createElement("span");
    sub.textContent = "Powered by MedBrains";
    sub.style.cssText = "font-weight:500;color:#5d677a;";
    brand.appendChild(sub);
    bar.appendChild(brand);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "Close";
    closeBtn.style.cssText =
      "padding:6px 12px;border-radius:6px;border:1px solid #dde2ea;background:#f3f5f9;color:#0b1220;cursor:pointer;font-weight:600;";
    closeBtn.addEventListener("click", closeModal);
    bar.appendChild(closeBtn);

    sheet.appendChild(bar);
    sheet.appendChild(createIframe(620));
    overlay.appendChild(sheet);
    overlay.addEventListener("click", (ev) => {
      if (ev.target === overlay) closeModal();
    });
    document.body.appendChild(overlay);
    closeBtn.focus();
  }

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeModal();
  });
  btn.addEventListener("click", openModal);
  document.body.appendChild(btn);
})();
