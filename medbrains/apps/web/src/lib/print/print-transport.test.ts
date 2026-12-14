import { afterEach, describe, expect, it, vi } from "vitest";
import { printHtmlDocument } from "./print-transport";

describe("printHtmlDocument", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    for (const frame of document.querySelectorAll("iframe")) {
      frame.remove();
    }
  });

  it("prints via a hidden iframe without opening a pop-up window", () => {
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    const created: HTMLIFrameElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = origCreate(tag);
      if (tag === "iframe") {
        created.push(el as HTMLIFrameElement);
      }
      return el;
    });

    const ok = printHtmlDocument("<!DOCTYPE html><html><body><h1>Receipt</h1></body></html>");
    expect(ok).toBe(true);
    expect(openSpy).not.toHaveBeenCalled();
    expect(created).toHaveLength(1);
    const frame = created[0];
    expect(frame.contentDocument?.body.innerHTML).toContain("Receipt");

    frame.contentWindow?.dispatchEvent(new Event("afterprint"));
    expect(frame.isConnected).toBe(false);
  });

  it("waits for iframe document.fonts.ready before calling print()", async () => {
    let resolveFonts: (() => void) | undefined;
    const fontsReady = new Promise<void>((resolve) => {
      resolveFonts = resolve;
    });
    const printMock = vi.fn();
    const focusMock = vi.fn();

    const fakeIframe = document.createElement("div") as unknown as HTMLIFrameElement;
    Object.defineProperty(fakeIframe, "contentDocument", {
      value: {
        open: vi.fn(),
        write: vi.fn(),
        close: vi.fn(),
        fonts: { ready: fontsReady },
      },
    });
    Object.defineProperty(fakeIframe, "contentWindow", {
      value: {
        focus: focusMock,
        print: printMock,
        addEventListener: vi.fn(),
      },
    });
    vi.spyOn(document, "createElement").mockReturnValue(fakeIframe);

    expect(printHtmlDocument("<p>OPD Card</p>")).toBe(true);
    expect(printMock).not.toHaveBeenCalled();

    resolveFonts?.();
    await fontsReady;
    await Promise.resolve();

    expect(focusMock).toHaveBeenCalledTimes(1);
    expect(printMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to window.open when iframe document cannot be created", () => {
    const fakeIframe = document.createElement("div") as unknown as HTMLIFrameElement;
    Object.defineProperty(fakeIframe, "contentDocument", { value: null });
    Object.defineProperty(fakeIframe, "contentWindow", { value: null });
    vi.spyOn(document, "createElement").mockReturnValue(fakeIframe);

    const write = vi.fn();
    const closeDoc = vi.fn();
    const focus = vi.fn();
    const print = vi.fn();
    const closeWin = vi.fn();
    vi.spyOn(window, "open").mockReturnValue({
      document: { write, close: closeDoc },
      focus,
      print,
      close: closeWin,
    } as unknown as Window);

    expect(printHtmlDocument("<p>Fallback</p>")).toBe(true);
    expect(write).toHaveBeenCalledWith("<p>Fallback</p>");
    expect(closeDoc).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(print).toHaveBeenCalledTimes(1);
    expect(closeWin).toHaveBeenCalledTimes(1);
  });

  it("uses top-level #mb-print-root and invokes desktop_print_window inside Tauri Desktop", async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const tauriWin = window as Window & {
      __TAURI_INTERNALS__?: { invoke?: (cmd: string) => Promise<unknown> };
    };
    tauriWin.__TAURI_INTERNALS__ = { invoke };
    const origRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof window.requestAnimationFrame;

    try {
      const ok = printHtmlDocument(
        "<!DOCTYPE html><html><head><style>.card{color:black}</style></head><body><div class='card'>UHID-1</div></body></html>",
      );
      expect(ok).toBe(true);
      await Promise.resolve();

      const root = document.getElementById("mb-print-root");
      expect(root?.textContent).toContain("UHID-1");
      expect(document.body.classList.contains("mb-printing")).toBe(true);
      expect(invoke).toHaveBeenCalledWith("desktop_print_window");

      window.dispatchEvent(new Event("afterprint"));
      expect(document.getElementById("mb-print-root")).toBeNull();
      expect(document.body.classList.contains("mb-printing")).toBe(false);
    } finally {
      delete tauriWin.__TAURI_INTERNALS__;
      window.requestAnimationFrame = origRaf;
    }
  });

  it("returns false when both hidden iframe and window.open are unavailable", () => {
    const fakeIframe = document.createElement("div") as unknown as HTMLIFrameElement;
    Object.defineProperty(fakeIframe, "contentDocument", { value: null });
    Object.defineProperty(fakeIframe, "contentWindow", { value: null });
    vi.spyOn(document, "createElement").mockReturnValue(fakeIframe);
    vi.spyOn(window, "open").mockReturnValue(null);

    expect(printHtmlDocument("<p>Blocked</p>")).toBe(false);
  });
});
