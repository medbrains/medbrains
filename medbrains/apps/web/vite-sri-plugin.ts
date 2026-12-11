import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type { Plugin } from "vite";
import { injectSriAttributes } from "./src/lib/sri.ts";

export { injectSriAttributes };

/** Computes a W3C Subresource Integrity `sha384-<base64>` digest for asset bytes. */
export function computeSriHash(content: string | Uint8Array): string {
  return `sha384-${createHash("sha384").update(content).digest("base64")}`;
}

/** Stamps SHA-384 SRI onto `dist/index.html` and refreshes its `.gz`/`.br` precompressed copies. */
export function stampBuiltIndexHtml(outDir: string): void {
  const idx = path.join(outDir, "index.html");
  if (!fs.existsSync(idx)) return;
  const html = fs.readFileSync(idx, "utf8");
  const stamped = injectSriAttributes(
    html,
    (p) => (fs.existsSync(path.join(outDir, p)) ? fs.readFileSync(path.join(outDir, p)) : undefined),
    computeSriHash,
  );
  if (stamped === html) return;
  fs.writeFileSync(idx, stamped, "utf8");
  const raw = Buffer.from(stamped, "utf8");
  if (fs.existsSync(`${idx}.gz`)) fs.writeFileSync(`${idx}.gz`, zlib.gzipSync(raw, { level: 9 }));
  if (fs.existsSync(`${idx}.br`)) fs.writeFileSync(`${idx}.br`, zlib.brotliCompressSync(raw));
}

/** Vite build plugin stamping SHA-384 SRI onto emitted `/assets/...` scripts and stylesheets. */
export function sriPlugin(): Plugin {
  let outDir = path.resolve(import.meta.dirname, "dist");
  return {
    name: "medbrains-sri",
    apply: "build",
    configResolved: (c) => {
      outDir = path.resolve(c.root, c.build.outDir);
    },
    closeBundle: { order: "post", sequential: true, handler: () => stampBuiltIndexHtml(outDir) },
  };
}
