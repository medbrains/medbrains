import { defineConfig, type PluginOption, type PreviewServer, type ViteDevServer } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";
import { compression } from "vite-plugin-compression2";
import wasm from "vite-plugin-wasm";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { execSync } from "child_process";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import pkg from "./package.json" with { type: "json" };
import { releaseName } from "./src/lib/release-name";
import { sriPlugin } from "./vite-sri-plugin.ts";

/** Where built source maps go: beside dist, never inside it. */
const SOURCE_MAP_DIR = path.resolve(import.meta.dirname, "sourcemaps");

/**
 * Source maps carry the original source, so they must never ship with the
 * app — production served every one of them from /assets until 2026-09-28.
 * They are still built (hidden) to decode client error reports, and moved
 * out of dist once the bundle is written — after the error-tracker upload
 * below has read them — so nothing that packages dist can publish them.
 */
function keepSourceMapsPrivate(): PluginOption {
  return {
    name: "keep-source-maps-private",
    apply: "build",
    closeBundle: {
      order: "post",
      sequential: true,
      handler() {
        const outDir = path.resolve(import.meta.dirname, "dist");
        const files = fs.readdirSync(outDir, { recursive: true, encoding: "utf8" });
        for (const file of files.filter((f) => f.endsWith(".map"))) {
          const target = path.join(SOURCE_MAP_DIR, file);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.renameSync(path.join(outDir, file), target);
        }
      },
    },
  };
}

/**
 * Uploads this build's source maps to the error tracker (the hospital's
 * Rustrak, or Sentry from the release workflow), keyed to the release the app
 * reports, so its stack traces read as source. Only when the build supplies
 * SENTRY_URL and SENTRY_AUTH_TOKEN; the plugin's own telemetry is off. An
 * upload failure is a warning, never a failed build, and commits and
 * finalizing are left to the release workflow, which has the full history.
 */
function uploadSourceMapsToErrorTracker(release: string): PluginOption[] {
  const url = process.env.SENTRY_URL;
  const authToken = process.env.SENTRY_AUTH_TOKEN;
  if (!url || !authToken) return [];
  return sentryVitePlugin({
    url,
    authToken,
    org: "medbrains",
    project: process.env.SENTRY_PROJECT ?? "medbrains",
    release: { name: release, inject: false, setCommits: false, finalize: false },
    errorHandler: (err) => console.warn(`source map upload skipped: ${err.message}`),
    telemetry: false,
  });
}

/**
 * The body-site picker's anatomy model (~33 MB) lives in public/anatomy for
 * dev (`make anatomy-sync`). A build pointed at a CDN must not ship it: drop
 * the copy unless VITE_ANATOMY_BASE_URL is same-origin (an offline install
 * serving the model beside the app keeps it).
 */
function anatomyOnlyWhenSameOrigin(): PluginOption {
  return {
    name: "anatomy-only-when-same-origin",
    apply: "build",
    closeBundle() {
      const base = process.env.VITE_ANATOMY_BASE_URL ?? "/anatomy";
      if (base.startsWith("/")) return;
      fs.rmSync(path.resolve(import.meta.dirname, "dist", "anatomy"), { recursive: true, force: true });
    },
  };
}

/** The marketing site's build (Astro, `website/` at the repo root). */
const WEBSITE_DIST = path.resolve(import.meta.dirname, "../../../website/dist");
const WEBSITE_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/** The website file a request names, or null when it is the app's. */
function websiteFile(url: string | undefined): string | null {
  const pathname = decodeURIComponent((url ?? "/").split("?")[0] ?? "/");
  const file =
    pathname === "/"
      ? path.join(WEBSITE_DIST, "index.html")
      : pathname.startsWith("/_astro/")
        ? path.join(WEBSITE_DIST, pathname)
        : path.join(WEBSITE_DIST, pathname, "index.html");
  const inside = path.resolve(file).startsWith(WEBSITE_DIST + path.sep);
  return inside && fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

/**
 * www.medbrains.in is the landing page, so the app shows that same page at
 * its own root instead of keeping a second copy that drifts. The build
 * copies the website in beside the SPA, its index as home.html (index.html
 * stays the SPA shell deep links fall back to; the server answers / with
 * home.html). Dev and preview answer the website's paths the same way.
 */
function websiteAtRoot(): PluginOption {
  let isBuild = false;
  const serveWebsite = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use((req, res, next) => {
      const file = websiteFile(req.url);
      if (!file) return next();
      res.setHeader("Content-Type", WEBSITE_TYPES[path.extname(file)] ?? "application/octet-stream");
      fs.createReadStream(file).pipe(res);
    });
  };
  return {
    name: "website-at-root",
    configResolved(config) {
      isBuild = config.command === "build";
    },
    configureServer: serveWebsite,
    configurePreviewServer: serveWebsite,
    closeBundle() {
      if (process.env.VITE_APP_ONLY === "true") return;
      const home = path.join(WEBSITE_DIST, "index.html");
      if (!isBuild || !fs.existsSync(home)) return;
      const outDir = path.resolve(import.meta.dirname, "dist");
      // ponytail: the app's own file wins any name clash (logo/, favicon).
      // The blog editor (admin/) loads its script from a CDN the app's CSP
      // refuses, so it lives on www only.
      const admin = path.join(WEBSITE_DIST, "admin");
      fs.cpSync(WEBSITE_DIST, outDir, {
        recursive: true,
        force: false,
        filter: (src) => src !== home && src !== admin,
      });
      const homeDst = path.join(outDir, "home.html");
      fs.copyFileSync(home, homeDst);
      // Precompress home.html so ServeFile serves .br/.gz with zero per-request CPU.
      const homeRaw = fs.readFileSync(homeDst);
      fs.writeFileSync(`${homeDst}.gz`, zlib.gzipSync(homeRaw, { level: 9 }));
      fs.writeFileSync(`${homeDst}.br`, zlib.brotliCompressSync(homeRaw));
    },
  };
}

/** Precompress static `dist/help` and `dist/locales` assets so `ServeDir` serves `.br`/`.gz` with zero runtime CPU. */
function precompressStaticDirs(): PluginOption {
  const TEXT_EXT = /\.(json|html|js|css|svg)$/i;
  const MAX_DIRS = 512;
  const MAX_FILES = 4096;
  const MAX_FILE_BYTES = 16 * 1024 * 1024;
  let outDir = "dist";
  return {
    name: "precompress-static-dirs",
    configResolved(cfg) {
      outDir = path.resolve(cfg.root, cfg.build.outDir);
    },
    closeBundle() {
      const queue = [path.join(outDir, "locales"), path.join(outDir, "help")];
      let dirs = 0;
      let files = 0;
      while (queue.length > 0 && dirs < MAX_DIRS) {
        const dir = queue.pop();
        if (!dir || !fs.existsSync(dir)) continue;
        dirs += 1;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (dirs + queue.length >= MAX_DIRS) throw new Error("precompress directory limit exceeded");
            queue.push(full);
          } else if (TEXT_EXT.test(entry.name)) {
            if (++files > MAX_FILES) throw new Error("precompress file limit exceeded");
            const raw = fs.readFileSync(full);
            if (raw.length < 1024 || raw.length > MAX_FILE_BYTES) continue;
            if (!fs.existsSync(`${full}.br`)) fs.writeFileSync(`${full}.br`, zlib.brotliCompressSync(raw));
            if (!fs.existsSync(`${full}.gz`)) fs.writeFileSync(`${full}.gz`, zlib.gzipSync(raw, { level: 9 }));
          }
        }
      }
    },
  };
}

export default defineConfig(async () => {
  const plugins: PluginOption[] = [
    react(),
    // `import Crab from "./crab.svg?react"` — custom illustrations as components.
    svgr(),
    wasm(),
    keepSourceMapsPrivate(),
    anatomyOnlyWhenSameOrigin(),
    websiteAtRoot(),
    precompressStaticDirs(),
    sriPlugin(),
    // Precompress hashed, immutable build assets once (brotli-max + gzip).
    // The server serves these directly (ServeDir precompressed_*), so the
    // bundle ships at max ratio with zero per-request CPU. Originals are kept
    // for clients that don't accept the encoding.
    compression({
      algorithms: ["brotliCompress", "gzip"],
      threshold: 1024,
      // Default filter excludes .wasm — but the Loro CRDT wasm is the single
      // largest asset (~3 MB) and compresses ~60% with brotli. Include it.
      include: [/\.(js|mjs|cjs|json|css|html|svg|wasm)$/i],
    }),
  ];
  const devHttpsDomain = process.env.DEV_HTTPS_DOMAIN ?? "medbrains.localhost";
  const devPort = Number.parseInt(process.env.VITE_DEV_PORT ?? "5173", 10);
  const reactScanDev = process.env.VITE_REACT_SCAN === "true";
  const workspaceRoot = path.resolve(import.meta.dirname, "../..");

  if (process.env.ANALYZE === "true") {
    const { visualizer } = await import("rollup-plugin-visualizer");
    plugins.push(
      visualizer({
        filename: "dist/stats.html",
        open: true,
        gzipSize: true,
        brotliSize: true,
      }),
    );
  }

  // Build identity, baked in at build time.
  //
  // "Which version are you on?" had no answer anywhere — not in the UI, not
  // in /api/health, not in a footer. On a hospital system that is the first
  // question support asks and the last one anybody can answer, and a browser
  // holding a stale cached bundle looks identical to one that is up to date.
  //
  // The commit is the same identity the deploy already fingerprints in
  // scripts/source-fingerprint.sh, so the string on the screen and the string
  // terraform prints are the same commit rather than two schemes that drift.
  const gitCommit = (() => {
    try {
      return execSync("git rev-parse --short=12 HEAD", { cwd: workspaceRoot })
        .toString()
        .trim();
    } catch {
      // A tarball or a container build with no .git is a normal way to build
      // this. Say so rather than pretending to a commit.
      return "unknown";
    }
  })();
  const gitDirty = (() => {
    try {
      return execSync("git status --porcelain -- crates apps packages", { cwd: workspaceRoot })
        .toString()
        .trim().length > 0;
    } catch {
      return false;
    }
  })();

  const appCommit = gitDirty ? `${gitCommit}+local` : gitCommit;
  const appRelease = releaseName(process.env.MEDBRAINS_RELEASE, appCommit);
  plugins.push(...uploadSourceMapsToErrorTracker(appRelease));

  return {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __APP_COMMIT__: JSON.stringify(appCommit),
      __APP_RELEASE__: JSON.stringify(appRelease),
      __APP_BUILT__: JSON.stringify(new Date().toISOString()),
    },
    cacheDir: process.env.VITE_CACHE_DIR ?? path.resolve(import.meta.dirname, "node_modules/.vite"),
    plugins,
    // Vite 8 changed CJS default-import interop: `import X from "cjs-dual-pkg"`
    // now yields the module-namespace object instead of the default export,
    // which breaks CJS/dual-package deps at runtime — e.g. lottie-react rendered
    // as an object ("Element type is invalid … got: object" in <CrabLottie>).
    // Restore the Vite 7 interop until those deps ship pure ESM. Deprecated flag;
    // revisit when lottie-react (and any other CJS default-imports) are ESM-only.
    legacy: {
      inconsistentCjsInterop: true,
    },
    resolve: {
      dedupe: ["react", "react-dom", "react-hook-form"],
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
        "@medbrains/design-system": path.resolve(workspaceRoot, "packages/design-system/src"),
        react: path.resolve(workspaceRoot, "node_modules/react"),
        "react-dom": path.resolve(workspaceRoot, "node_modules/react-dom"),
      },
    },
    css: {
      preprocessorOptions: {
        scss: {
          api: "modern-compiler",
        },
      },
    },
    build: {
      cssCodeSplit: true,
      modulePreload: {
        polyfill: false,
      },
      reportCompressedSize: false,
      sourcemap: "hidden",
      target: "es2022",
      // Strip console.log/info/debug (which may log PHI) from production builds
      // via dead-code elimination; console.warn/error are KEPT — error is the
      // client-error report hook in main.tsx, warn is operational. The oxc
      // minifier drops `debugger` by default. (Vite 8 ignores the old
      // `esbuild.pure`/`drop` options, so they had silently stopped working.)
      rolldownOptions: {
        treeshake: { manualPureFunctions: ["console.log", "console.info", "console.debug"] },
        output: {
          // Group tightly coupled UI/runtime packages into two cacheable vendor chunks
          // (keeping React + Mantine + Floating-UI together avoids cross-chunk TDZ cycles)
          // so entry HTML stops preloading 90+ sub-2 KiB micro-chunks.
          codeSplitting: {
            minSize: 20_000,
            groups: [
              {
                name: "vendor-ui",
                test: /node_modules\/(react|react-dom|scheduler|@mantine|@floating-ui|@tabler\/icons-react|clsx)/,
                priority: 20,
              },
              {
                name: "vendor-data",
                test: /node_modules\/(@tanstack|zustand|zod|i18next|react-i18next|react-router|dayjs)/,
                priority: 10,
              },
            ],
          },
        },
      },
      // No custom manualChunks. A hand-rolled split forced interdependent
      // modules (Mantine family, dayjs, and app barrel-file re-exports) into
      // separate chunks, creating cross-chunk circular deps and broken ESM init
      // order — the prod-only "Cannot access 'X' before initialization" / "Jk is
      // not a function" crashes. Rollup's automatic chunking computes a
      // TDZ-safe order and still code-splits the lazy routes. See vitejs/vite
      // discussion #14090 and issue #12209. Circular deps are caught separately
      // by `make check-circular` (madge) — see Makefile.
    },
    // Pre-bundle the tiptap editor deps so adding them never triggers a
    // late re-optimize / 504 "Outdated Optimize Dep" on the dev server.
    optimizeDeps: {
      include: [
        "@mantine/tiptap",
        "@tiptap/react",
        "@tiptap/starter-kit",
        "@tiptap/extension-link",
      ],
    },
    server: {
      host: "127.0.0.1",
      port: devPort,
      strictPort: !reactScanDev,
      // Live reload through the HTTPS proxy only when `make dev` runs one (it
      // sets DEV_HTTPS_DOMAIN). Without it — `make dev-frontend`, Playwright —
      // a socket aimed at the proxy fails and Vite reloads the page mid-test.
      hmr:
        reactScanDev || !process.env.DEV_HTTPS_DOMAIN
        ? {
            protocol: "ws",
            host: "127.0.0.1",
            clientPort: devPort,
            path: "/vite-hmr",
          }
        : {
            protocol: "wss",
            host: devHttpsDomain,
            clientPort: 443,
            path: "/vite-hmr",
          },
      proxy: {
        // `VITE_API_PROXY` points a dev server at another backend (e2e runs a branch's server elsewhere).
        "/api": {
          target: process.env.VITE_API_PROXY ?? "http://localhost:3000",
          changeOrigin: true,
          cookieDomainRewrite: "",
        },
        // The boards' live queue and alert sockets. Without this a board on
        // the dev server connected to nothing: calls arrived only through
        // polling and nothing was ever announced.
        // The user guide's dev server (apps/docs, `pnpm --filter @medbrains/docs dev`).
        "/help": { target: "http://localhost:3010", changeOrigin: true },
        "/ws": {
          target: (process.env.VITE_API_PROXY ?? "http://localhost:3000").replace(/^http/, "ws"),
          ws: true,
          changeOrigin: true,
        },
      },
    },
  };
});
