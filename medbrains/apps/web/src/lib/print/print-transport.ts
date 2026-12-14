/**
 * Prints an HTML document inside an off-screen same-origin iframe so printing
 * works in Tauri Desktop (WKWebView / WebView2) and pop-up-blocked browsers
 * without calling `window.open`, and without relying on inline `<script>` tags
 * that strict CSP (`script-src 'self'`) would block.
 */

const CLEANUP_TIMEOUT_MS = 60_000;

/**
 * Writes `html` into a hidden iframe, waits for web fonts to load, invokes
 * `contentWindow.print()`, and removes the iframe once printing finishes.
 * Falls back to `window.open` only if an iframe document cannot be created.
 */
export function printHtmlDocument(
  html: string,
  fallbackWindowFeatures = "width=900,height=700",
): boolean {
  if (printViaHiddenIframe(html)) {
    return true;
  }
  return printViaPopupFallback(html, fallbackWindowFeatures);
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
