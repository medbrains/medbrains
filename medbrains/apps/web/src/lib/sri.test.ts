import { describe, expect, it } from "vitest";
import { computeSriHash } from "../../vite-sri-plugin";
import { injectSriAttributes } from "./sri";

const SHA = "sha384-C0LlnaQU2vZztZSEGMSB6tFSS6/D28uY7v+PpJmExsM+Ooq+i21YkyyUhtFJC5ha";

describe("SRI helpers", () => {
  const assets: Record<string, string | Uint8Array> = {
    "assets/a.js": "export const ok = true;",
    "assets/b.js": "window.app = 1;",
    "assets/a.css": new TextEncoder().encode("body{color:#000}"),
    "assets/b.css": "@media print{body{margin:0}}",
  };
  const get = (p: string) => assets[p];

  it("hashes strings and Uint8Array identically with SHA-384", () => {
    expect(computeSriHash("medbrains")).toBe(SHA);
    expect(computeSriHash(new TextEncoder().encode("medbrains"))).toBe(SHA);
  });

  it("stamps integrity and crossorigin on local assets and skips others", () => {
    const html = [
      '<link rel="stylesheet" crossorigin href="/assets/a.css">',
      '<link rel="stylesheet" href="/assets/b.css" />',
      '<script type="module" crossorigin src="/assets/a.js"></script>',
      '<script type="module" src="/assets/b.js"></script>',
    ].join("\n");
    const out = injectSriAttributes(html, get, computeSriHash);
    const h = (k: string) => computeSriHash(assets[k] ?? "");
    for (const expected of [
      `crossorigin="anonymous" href="/assets/a.css" integrity="${h("assets/a.css")}">`,
      `href="/assets/b.css" crossorigin="anonymous" integrity="${h("assets/b.css")}" />`,
      `crossorigin="anonymous" src="/assets/a.js" integrity="${h("assets/a.js")}"></script>`,
      `src="/assets/b.js" crossorigin="anonymous" integrity="${h("assets/b.js")}"></script>`,
    ]) {
      expect(out).toContain(expected);
    }
    const skip = [
      '<script src="https://cdn.example.com/x.js"></script>',
      '<link rel="stylesheet" href="https://cdn.example.com/x.css">',
      '<script type="module" src="/assets/missing.js"></script>',
      '<link rel="stylesheet" href="/assets/missing.css">',
      '<link rel="preload" as="font" href="/assets/f.woff2">',
      '<script type="module" src="/assets/b.js" integrity="sha384-existing"></script>',
    ].join("\n");
    expect(injectSriAttributes(skip, get, computeSriHash)).toBe(skip);
  });
});
