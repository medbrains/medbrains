/**
 * Prints an HTML document cleanly across Tauri Desktop (macOS WKWebView /
 * Windows WebView2) and browsers without calling `window.open` pop-ups or
 * relying on inline `<script>` tags blocked by strict CSP (`script-src 'self'`).
 *
 * - Inside Tauri Desktop: mounts a top-level `#mb-print-root` container hidden
 *   on screen and isolated via `@media print`, then invokes the native Rust
 *   `desktop_print_window` command (`NSPrintOperation` on macOS, WebView2 print
 *   UI on Windows) because macOS WKWebView silently ignores iframe `print()`.
 * - In browsers: prints via an off-screen same-origin iframe.
 */

const CLEANUP_TIMEOUT_MS = 60_000;
const PRINT_ROOT_ID = "mb-print-root";
const PRINT_STYLE_ID = "mb-print-style";
const PRINTING_BODY_CLASS = "mb-printing";

interface TauriInternals {
  invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

type TauriWindow = Window & { __TAURI_INTERNALS__?: TauriInternals };

/**
 * Prints `html` using native Tauri window printing when running inside
 * MedBrains Desktop, or a hidden iframe in regular browsers.
 */
export function printHtmlDocument(
  html: string,
  fallbackWindowFeatures = "width=900,height=700",
): boolean {
  const tauriInvoke = getTauriInvoke();
  if (tauriInvoke && printViaTauriTopLevel(html, tauriInvoke)) {
    return true;
  }
  if (printViaHiddenIframe(html)) {
    return true;
  }
  return printViaPopupFallback(html, fallbackWindowFeatures);
}

/** Returns Tauri 2's IPC `invoke` bridge when running inside MedBrains Desktop. */
function getTauriInvoke(): TauriInternals["invoke"] | null {
  if (typeof window === "undefined") return null;
  const invoke = (window as TauriWindow).__TAURI_INTERNALS__?.invoke;
  return typeof invoke === "function" ? invoke : null;
}

/** Mounts isolated `@media print` markup on the top-level document and invokes Tauri print. */
function printViaTauriTopLevel(
  html: string,
  invoke: NonNullable<TauriInternals["invoke"]>,
): boolean {
  if (typeof document === "undefined" || !document.body || !document.head) {
    return false;
  }

  cleanupTopLevelPrintNodes();

  const parsed = new DOMParser().parseFromString(html, "text/html");
  const docStyles = Array.from(parsed.querySelectorAll("style"))
    .map((el) => el.textContent ?? "")
    .join("\n");

  const styleEl = document.createElement("style");
  styleEl.id = PRINT_STYLE_ID;
  styleEl.textContent =
    `@media screen { #${PRINT_ROOT_ID} { display: none !important; } }\n` +
    `@media print {\n` +
    `  body.${PRINTING_BODY_CLASS} > *:not(#${PRINT_ROOT_ID}) { display: none !important; }\n` +
    `  body.${PRINTING_BODY_CLASS} { margin: 0 !important; padding: 0 !important; background: #fff !important; }\n` +
    `  #${PRINT_ROOT_ID} { display: block !important; }\n` +
    `  ${docStyles}\n` +
    `}`;

  const root = document.createElement("div");
  root.id = PRINT_ROOT_ID;
  root.setAttribute("aria-hidden", "true");
  for (const child of Array.from(parsed.body.childNodes)) {
    root.appendChild(document.importNode(child, true));
  }

  document.head.appendChild(styleEl);
  document.body.appendChild(root);
  document.body.classList.add(PRINTING_BODY_CLASS);

  let cleaned = false;
  /** Removes top-level print nodes after the OS print sheet closes or times out. */
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.clearTimeout(timer);
    window.removeEventListener("afterprint", cleanup);
    window.removeEventListener("focus", onFocusCleanup);
    cleanupTopLevelPrintNodes();
  };
  /** Cleans up once focus returns to the window after macOS NSPrintOperation closes. */
  const onFocusCleanup = () => {
    window.setTimeout(cleanup, 300);
  };
  const timer = window.setTimeout(cleanup, CLEANUP_TIMEOUT_MS);
  window.addEventListener("afterprint", cleanup, { once: true });

  /** Triggers Tauri's native WebviewWindow::print() after layout and fonts settle. */
  const triggerNativePrint = () => {
    window.addEventListener("focus", onFocusCleanup, { once: true });
    void invoke("desktop_print_window").catch(() => {
      window.print();
    });
  };

  runAfterFonts(document, () => {
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(triggerNativePrint);
    } else {
      triggerNativePrint();
    }
  });
  return true;
}

/** Removes any active top-level print container and stylesheet. */
function cleanupTopLevelPrintNodes(): void {
  document.getElementById(PRINT_ROOT_ID)?.remove();
  document.getElementById(PRINT_STYLE_ID)?.remove();
  document.body?.classList.remove(PRINTING_BODY_CLASS);
}

/** Attempts to render and print `html` using an off-screen iframe. */
function printViaHiddenIframe(html: string): boolean {
  if (typeof document === "undefined" || !document.body) {
    return false;
  }

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();
  scheduleFramePrint(iframe, doc, win);
  return true;
}

/** Runs `action` after `doc.fonts.ready` settles, or immediately when fonts API is absent. */
function runAfterFonts(doc: Document, action: () => void): void {
  if (doc.fonts !== undefined) {
    void doc.fonts.ready.then(action, action);
  } else {
    action();
  }
}

/** Triggers print once iframe fonts are ready and removes the frame afterward. */
function scheduleFramePrint(iframe: HTMLIFrameElement, doc: Document, win: Window): void {
  let cleaned = false;
  /** Removes the hidden print iframe once printing finishes or times out. */
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.clearTimeout(timer);
    iframe.remove();
  };
  const timer = window.setTimeout(cleanup, CLEANUP_TIMEOUT_MS);
  win.addEventListener("afterprint", cleanup, { once: true });

  /** Focuses the hidden iframe and opens the OS print dialog. */
  const invokePrint = () => {
    win.focus();
    win.print();
  };

  runAfterFonts(doc, invokePrint);
}

/** Fallback when no DOM body/iframe is available; opens a blank popup window. */
function printViaPopupFallback(html: string, features: string): boolean {
  const win = window.open("", "_blank", features);
  if (!win) {
    return false;
  }
  win.document.write(html);
  win.document.close();
  /** Focuses the fallback window, prints it, and closes it. */
  const invokePrint = () => {
    win.focus();
    win.print();
    win.close();
  };
  runAfterFonts(win.document, invokePrint);
  return true;
}
