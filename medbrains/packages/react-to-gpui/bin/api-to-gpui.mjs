#!/usr/bin/env node
/**
 * Generates the canonical GPUI Desktop API & Service catalog (`api_catalog.generated.rs`)
 * from all `packages/api/src/modules/*.ts` modules and `apps/web/src/**\/*.service.ts` files.
 *
 * Usage:
 *   node packages/react-to-gpui/bin/api-to-gpui.mjs --out <dir-or-file>
 *   node packages/react-to-gpui/bin/api-to-gpui.mjs --check <dir-or-file>
 *   node packages/react-to-gpui/bin/api-to-gpui.mjs --stats
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MEDBRAINS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const DEFAULT_API_DIR = path.join(MEDBRAINS_DIR, "packages/api/src/modules");
const DEFAULT_WEB_SRC = path.join(MEDBRAINS_DIR, "apps/web/src");
const MAX_FILES = 4_000;
const OFFLINE_MODULES = new Set(["registration", "patients", "opd"]);
const OFFLINE_SERVICE_RE = /(?:^|\/)(?:registration|patients?|patientDetail|opd)\b/i;

/** Compare two strings in deterministic ASCII / code-point order. */
function compareCodePoint(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Advance past a JS/TS single, double, or nested template string starting at `pos`. */
function skipJsString(src, pos) {
  const quote = src[pos];
  let i = pos + 1;
  if (quote !== "`") {
    while (i < src.length) {
      if (src[i] === "\\") i += 2;
      else if (src[i] === quote) return i + 1;
      else i += 1;
    }
    return src.length;
  }
  while (i < src.length) {
    if (src[i] === "\\") { i += 2; continue; }
    if (src[i] === "$" && src[i + 1] === "{") {
      i += 2;
      let depth = 1;
      while (i < src.length && depth > 0) {
        if ("'\"`".includes(src[i])) { i = skipJsString(src, i); continue; }
        if (src[i] === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i += 1; continue; }
        if (src[i] === "/" && src[i + 1] === "*") { i += 2; while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i += 1; i += 2; continue; }
        if (src[i] === "{") depth += 1;
        else if (src[i] === "}") depth -= 1;
        i += 1;
      }
      continue;
    }
    if (src[i] === "`") return i + 1;
    i += 1;
  }
  return src.length;
}

/** Skip whitespace and JS line/block comments starting at `pos`. */
function skipTrivia(src, pos) {
  let i = pos;
  while (i < src.length) {
    if (/\s/.test(src[i])) { i += 1; continue; }
    if (src[i] === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i += 1; continue; }
    if (src[i] === "/" && src[i + 1] === "*") { i += 2; while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i += 1; i += 2; continue; }
    break;
  }
  return i;
}

/** Normalize a raw JS/TS template URL literal into a clean single-line `{param}` path template. */
export function normalizePathTemplate(raw) {
  const cleaned = String(raw ?? "").replace(/^\$\{getApiBase\(\)\}/, "");
  let out = "";
  let i = 0;
  while (i < cleaned.length) {
    if (cleaned[i] === "$" && cleaned[i + 1] === "{") {
      let j = i + 2;
      let depth = 1;
      while (j < cleaned.length && depth > 0) {
        if ("'\"`".includes(cleaned[j])) { j = skipJsString(cleaned, j); continue; }
        if (cleaned[j] === "{") depth += 1;
        else if (cleaned[j] === "}") depth -= 1;
        j += 1;
      }
      const expr = cleaned.slice(i + 2, j - 1).replace(/\s+/g, " ").trim();
      const unwrapped =
        expr.startsWith("encodeURIComponent(") && expr.endsWith(")")
          ? expr.slice("encodeURIComponent(".length, -1).trim()
          : expr;
      if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(unwrapped)) {
        const seg = unwrapped.split(".").at(-1);
        if (/^(?:qs|sp|query|queryString|search)$/.test(seg)) {
          out += out.endsWith("?") ? "{query}" : "?{query}";
        } else {
          out += `{${seg}}`;
        }
      } else if (/\?|URLSearchParams|\bqs\b|\bsp\b|\bquery\b/i.test(expr)) {
        out += out.endsWith("?") ? "{query}" : "?{query}";
      } else {
        out += "{param}";
      }
      i = j;
      continue;
    }
    out += cleaned[i];
    i += 1;
  }
  return out.replace(/\s+/g, "").replace(/\?\?+/g, "?");
}

/** Extract the first URL path literal/template from a method body, skipping comments. */
function extractPathFromBody(body) {
  let i = 0;
  while (i < body.length) {
    if (body[i] === "/" && body[i + 1] === "/") {
      while (i < body.length && body[i] !== "\n") i += 1;
      i += 1;
      continue;
    }
    if (body[i] === "/" && body[i + 1] === "*") {
      i += 2;
      while (i < body.length && !(body[i] === "*" && body[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if ("'\"`".includes(body[i])) {
      const end = skipJsString(body, i);
      const lit = body.slice(i + 1, end - 1);
      if (lit.startsWith("/") || /^\$\{getApiBase\(\)\}\//.test(lit)) return normalizePathTemplate(lit);
      i = end;
      continue;
    }
    i += 1;
  }
  if (/\brefreshSession\s*\(/.test(body)) return "/auth/refresh";
  return null;
}

/** Extract HTTP method (`GET`/`POST`/`PUT`/`PATCH`/`DELETE`) from a method body. */
function extractHttpMethod(body) {
  const match = /\bmethod\s*:\s*["'](GET|POST|PUT|PATCH|DELETE)["']/i.exec(body);
  if (match) return match[1].toUpperCase();
  if (/\brefreshSession\s*\(/.test(body)) return "POST";
  return "GET";
}

/** Parse one `packages/api/src/modules/<module>.ts` file and return all extracted endpoint specs. */
export function parseApiModule(source, moduleName) {
  const expMatch = /export\s+const\s+(\w+)\s*=\s*\{/.exec(source);
  if (!expMatch) return [];
  const apiObject = expMatch[1];
  const endpoints = [];
  let i = source.indexOf("{", expMatch.index) + 1;
  while (i < source.length) {
    i = skipTrivia(source, i);
    if (i >= source.length || source[i] === "}") break;
    const keyMatch = /^([A-Za-z_$]\w*)\s*:/.exec(source.slice(i));
    if (!keyMatch) { i += 1; continue; }
    const method = keyMatch[1];
    const start = i + keyMatch[0].length;
    let [j, brace, paren, bracket, angle] = [start, 0, 0, 0, 0];
    while (j < source.length) {
      const ch = source[j];
      if ("'\"`".includes(ch)) { j = skipJsString(source, j); continue; }
      if (ch === "/" && source[j + 1] === "/") { while (j < source.length && source[j] !== "\n") j += 1; continue; }
      if (ch === "/" && source[j + 1] === "*") { j += 2; while (j < source.length && !(source[j] === "*" && source[j + 1] === "/")) j += 1; j += 2; continue; }
      if (ch === "=" && source[j + 1] === ">") { j += 2; continue; }
      if (ch === "{") brace += 1;
      else if (ch === "}") { if (brace === 0 && paren === 0 && bracket === 0 && angle === 0) break; brace -= 1; }
      else if (ch === "(") paren += 1;
      else if (ch === ")") paren -= 1;
      else if (ch === "[") bracket += 1;
      else if (ch === "]") bracket -= 1;
      else if (ch === "<" && (angle > 0 || (brace === 0 && paren === 0 && /[A-Za-z0-9_$]/.test(source[j - 1] ?? "")))) angle += 1;
      else if (ch === ">" && angle > 0) angle -= 1;
      else if (ch === "," && brace === 0 && paren === 0 && bracket === 0 && angle === 0) break;
      j += 1;
    }
    const body = source.slice(start, j);
    const pathTemplate = extractPathFromBody(body);
    if (pathTemplate) {
      const httpMethod = extractHttpMethod(body);
      const pathOnly = pathTemplate.split("?")[0];
      const pathParams = [...pathOnly.matchAll(/\{([A-Za-z_]\w*)\}/g)].map((m) => m[1]);
      endpoints.push({
        module: moduleName,
        apiObject,
        method,
        httpMethod,
        pathTemplate,
        pathParams,
        hasQuery: pathTemplate.includes("?") || /\bURLSearchParams\b/.test(body),
        offlineQueueable: httpMethod !== "GET" && OFFLINE_MODULES.has(moduleName),
      });
    }
    i = j + 1;
  }
  return endpoints;
}

/** Scan all `*.ts` API modules in `apiDir` in deterministic alphabetical order. */
export function scanApiModules(apiDir = DEFAULT_API_DIR) {
  const files = fs.readdirSync(apiDir).filter((f) => f.endsWith(".ts")).sort(compareCodePoint);
  const [modules, endpoints] = [[], []];
  for (const file of files) {
    const moduleName = file.slice(0, -3);
    const parsed = parseApiModule(fs.readFileSync(path.join(apiDir, file), "utf8"), moduleName);
    modules.push({ name: moduleName, count: parsed.length });
    endpoints.push(...parsed);
  }
  return { modules, endpoints };
}

/** Recursively scan `webSrcDir` for `*.service.ts` files and map each service to its API modules. */
export function scanServices(webSrcDir = DEFAULT_WEB_SRC) {
  if (!fs.existsSync(webSrcDir)) return [];
  const files = [];
  const stack = [webSrcDir];
  while (stack.length > 0 && files.length < MAX_FILES) {
    const dir = stack.pop();
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => compareCodePoint(a.name, b.name))) {
      if (ent.name === "node_modules" || ent.name === "dist") continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) stack.push(full);
      else if (ent.isFile() && ent.name.endsWith(".service.ts")) files.push(full);
    }
  }
  return files.sort(compareCodePoint).map((file) => {
    const rel = path.relative(webSrcDir, file).split(path.sep).join("/");
    const src = fs.readFileSync(file, "utf8");
    const mods = new Set([...src.matchAll(/from\s+["']@medbrains\/api\/modules\/([^"']+)["']/g)].map((m) => m[1]));
    const methods = new Set([...src.matchAll(/\b(?:[A-Za-z]\w*Api|api)\.([A-Za-z_]\w*)\s*\(/g)].map((m) => m[1]));
    const sortedMods = [...mods].sort(compareCodePoint);
    const offlineCapable = OFFLINE_SERVICE_RE.test(rel) || sortedMods.some((m) => OFFLINE_MODULES.has(m));
    return { service: rel, modules: sortedMods, methods: [...methods].sort(compareCodePoint), offlineCapable };
  });
}

/** Build the complete deterministic API + Service catalog and summary statistics. */
export function buildApiCatalog(apiDir = DEFAULT_API_DIR, webSrcDir = DEFAULT_WEB_SRC) {
  const { modules, endpoints } = scanApiModules(apiDir);
  const services = scanServices(webSrcDir);
  const byHttpMethod = { GET: 0, POST: 0, PUT: 0, PATCH: 0, DELETE: 0 };
  let offlineQueueable = 0;
  for (const ep of endpoints) {
    byHttpMethod[ep.httpMethod] = (byHttpMethod[ep.httpMethod] ?? 0) + 1;
    if (ep.offlineQueueable) offlineQueueable += 1;
  }
  return {
    modules,
    endpoints,
    services,
    stats: {
      modules: modules.length,
      endpoints: endpoints.length,
      services: services.length,
      offlineQueueable,
      offlineCapableServices: services.filter((s) => s.offlineCapable).length,
      byHttpMethod,
    },
  };
}

/** Format a `&[&str]` slice literal to match `rustfmt --edition 2024` array_width (60) and max_width (100). */
function formatStrSlice(items, colPrefixLen) {
  if (items.length === 0) return "&[]";
  const one = `&[${items.map((s) => JSON.stringify(s)).join(", ")}]`;
  if (one.length <= 61 && colPrefixLen + one.length <= 99) return one;
  return `&[\n${items.map((s) => `            ${JSON.stringify(s)},`).join("\n")}\n        ]`;
}

/** Convert an uppercase HTTP verb string into its `HttpMethod::*` Rust variant. */
function httpVariant(verb) {
  const map = { GET: "Get", POST: "Post", PUT: "Put", PATCH: "Patch", DELETE: "Delete" };
  return `HttpMethod::${map[verb] ?? "Get"}`;
}

/** Emit the complete `rustfmt --edition 2024`-valid `api_catalog.generated.rs` module. */
export function emitApiCatalogRust(catalog) {
  const epRows = catalog.endpoints.map(
    (e) =>
      `    ApiEndpointSpec {\n        module: ${JSON.stringify(e.module)},\n        method: ${JSON.stringify(e.method)},\n        http_method: ${httpVariant(e.httpMethod)},\n        path_template: ${JSON.stringify(e.pathTemplate)},\n        offline_queueable: ${e.offlineQueueable},\n    },`,
  );
  const svcRows = catalog.services.map(
    (s) =>
      `    ServiceModuleSpec {\n        service: ${JSON.stringify(s.service)},\n        modules: ${formatStrSlice(s.modules, 17)},\n        offline_capable: ${s.offlineCapable},\n    },`,
  );
  return [
    "//! Generated MedBrains GPUI Desktop API and service catalog.\n//!\n//! GENERATED by `@medbrains/react-to-gpui` (`api-to-gpui.mjs`) from\n//! `packages/api/src/modules/*.ts` and `apps/web/src/**/*.service.ts`.\n//! Do not edit by hand; regenerate with `--out`.",
    "use std::fmt;",
    "/// HTTP header identifying native MedBrains desktop API traffic.\npub const DESKTOP_CLIENT_HEADER: &str = \"X-MedBrains-Client\";",
    "/// Canonical client identifier value sent on every desktop API request.\npub const DESKTOP_CLIENT_VALUE: &str = \"medbrains-desktop\";",
    "/// HTTP verb for an extracted MedBrains API endpoint.\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub enum HttpMethod {\n    /// HTTP GET read request.\n    Get,\n    /// HTTP POST create or action request.\n    Post,\n    /// HTTP PUT full or stateful update request.\n    Put,\n    /// HTTP PATCH partial update request.\n    Patch,\n    /// HTTP DELETE removal request.\n    Delete,\n}",
    "impl HttpMethod {\n    /// Return the uppercase HTTP verb string.\n    #[must_use]\n    pub const fn as_str(self) -> &'static str {\n        match self {\n            Self::Get => \"GET\",\n            Self::Post => \"POST\",\n            Self::Put => \"PUT\",\n            Self::Patch => \"PATCH\",\n            Self::Delete => \"DELETE\",\n        }\n    }\n}",
    "/// One extracted MedBrains API endpoint definition.\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub struct ApiEndpointSpec {\n    /// Source API module slug (e.g. `patients`, `opd`).\n    pub module: &'static str,\n    /// Exported TypeScript client method name.\n    pub method: &'static str,\n    /// HTTP verb for this endpoint.\n    pub http_method: HttpMethod,\n    /// Normalized URL path template with `{param}` placeholders.\n    pub path_template: &'static str,\n    /// Whether mutations on this endpoint can queue offline (Registration + OPD).\n    pub offline_queueable: bool,\n}",
    "/// One web `*.service.ts` boundary mapped to its backing API modules.\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub struct ServiceModuleSpec {\n    /// Relative path under `apps/web/src`.\n    pub service: &'static str,\n    /// Backing `@medbrains/api/modules/*` slugs imported by this service.\n    pub modules: &'static [&'static str],\n    /// Whether this service wraps offline-capable Registration or OPD flows.\n    pub offline_capable: bool,\n}",
    `/// Every extracted MedBrains API endpoint (${catalog.endpoints.length} endpoints across ${catalog.modules.length} modules).\npub const API_ENDPOINTS: &[ApiEndpointSpec] = &[\n${epRows.join("\n")}\n];`,
    `/// Every MedBrains web service boundary (${catalog.services.length} services).\npub const SERVICE_MODULES: &[ServiceModuleSpec] = &[\n${svcRows.join("\n")}\n];`,
    "/// Prepared HTTP request produced by [`ApiClient::build_request`].\n#[derive(Debug, Clone, PartialEq, Eq)]\npub struct ApiRequest {\n    /// HTTP verb to execute.\n    pub method: HttpMethod,\n    /// Fully resolved request URL.\n    pub url: String,\n    /// HTTP headers including `X-MedBrains-Client` and optional Bearer token.\n    pub headers: Vec<(String, String)>,\n    /// Optional serialized JSON request body.\n    pub body: Option<String>,\n    /// Whether this request may be enqueued offline on transport failure.\n    pub offline_queueable: bool,\n}",
    "/// Raw HTTP response returned by an [`ApiTransport`] implementation.\n#[derive(Debug, Clone, PartialEq, Eq)]\npub struct ApiResponse {\n    /// HTTP status code.\n    pub status: u16,\n    /// Response payload body.\n    pub body: String,\n}",
    "/// Errors returned while resolving or dispatching a catalog endpoint.\n#[derive(Debug, Clone, PartialEq, Eq)]\npub enum ApiError {\n    /// Requested `(module, method)` pair does not exist in [`API_ENDPOINTS`].\n    UnknownEndpoint {\n        /// Requested API module slug.\n        module: String,\n        /// Requested API method name.\n        method: String,\n    },\n    /// Required `{param}` path placeholder was not provided.\n    MissingParam(String),\n    /// Underlying HTTP transport returned an error.\n    Transport(String),\n}",
    "impl fmt::Display for ApiError {\n    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {\n        match self {\n            Self::UnknownEndpoint { module, method } => {\n                write!(f, \"unknown API endpoint: {module}.{method}\")\n            }\n            Self::MissingParam(name) => write!(f, \"missing path parameter: {name}\"),\n            Self::Transport(msg) => write!(f, \"API transport error: {msg}\"),\n        }\n    }\n}",
    "impl std::error::Error for ApiError {}",
    "/// Pluggable HTTP transport used by [`ApiClient`].\npub trait ApiTransport {\n    /// Execute a prepared [`ApiRequest`] and return the raw [`ApiResponse`].\n    ///\n    /// # Errors\n    /// Returns [`ApiError::Transport`] if the underlying HTTP call fails.\n    fn execute(&self, request: ApiRequest) -> Result<ApiResponse, ApiError>;\n}",
    "/// Typed GPUI desktop API client dispatching against [`API_ENDPOINTS`].\n#[derive(Debug, Clone)]\npub struct ApiClient<T> {\n    base_url: String,\n    bearer_token: Option<String>,\n    transport: T,\n}",
    "impl<T> ApiClient<T> {\n    /// Create a new [`ApiClient`] targeting `base_url` with `transport`.\n    #[must_use]\n    pub fn new(base_url: impl Into<String>, transport: T) -> Self {\n        Self {\n            base_url: base_url.into().trim_end_matches('/').to_string(),\n            bearer_token: None,\n            transport,\n        }\n    }\n\n    /// Attach a Bearer authentication token sent on subsequent API requests.\n    #[must_use]\n    pub fn with_bearer_token(mut self, token: impl Into<String>) -> Self {\n        self.bearer_token = Some(token.into());\n        self\n    }\n\n    /// Build a fully resolved [`ApiRequest`] with desktop client and Bearer headers.\n    ///\n    /// # Errors\n    /// Returns [`ApiError::MissingParam`] if any `{param}` placeholder is missing.\n    pub fn build_request(\n        &self,\n        spec: &ApiEndpointSpec,\n        path_params: &[(&str, &str)],\n        query: Option<&str>,\n        body: Option<String>,\n    ) -> Result<ApiRequest, ApiError> {\n        let base_template = spec.path_template.split('?').next().unwrap_or(\"\");\n        let mut resolved = String::with_capacity(base_template.len());\n        let mut rest = base_template;\n        while let Some(open) = rest.find('{') {\n            resolved.push_str(&rest[..open]);\n            let after = &rest[open + 1..];\n            let Some(close) = after.find('}') else {\n                resolved.push('{');\n                rest = after;\n                continue;\n            };\n            let name = &after[..close];\n            let Some((_, value)) = path_params.iter().find(|(k, _)| *k == name) else {\n                return Err(ApiError::MissingParam(name.to_string()));\n            };\n            resolved.push_str(value);\n            rest = &after[close + 1..];\n        }\n        resolved.push_str(rest);\n        let mut url = format!(\"{}{}\", self.base_url, resolved);\n        if let Some(qs) = query.filter(|q| !q.is_empty()) {\n            url.push('?');\n            url.push_str(qs.trim_start_matches('?'));\n        }\n        let mut headers = vec![(\n            DESKTOP_CLIENT_HEADER.to_string(),\n            DESKTOP_CLIENT_VALUE.to_string(),\n        )];\n        if let Some(token) = &self.bearer_token {\n            headers.push((\"Authorization\".to_string(), format!(\"Bearer {token}\")));\n        }\n        Ok(ApiRequest {\n            method: spec.http_method,\n            url,\n            headers,\n            body,\n            offline_queueable: spec.offline_queueable,\n        })\n    }\n}",
    "impl<T: ApiTransport> ApiClient<T> {\n    /// Look up `(module, method)` in [`API_ENDPOINTS`], build headers, and dispatch the call.\n    ///\n    /// # Errors\n    /// Returns [`ApiError::UnknownEndpoint`], [`ApiError::MissingParam`], or [`ApiError::Transport`].\n    pub async fn call_endpoint(\n        &self,\n        module: &str,\n        method: &str,\n        path_params: &[(&str, &str)],\n        query: Option<&str>,\n        body: Option<String>,\n    ) -> Result<ApiResponse, ApiError> {\n        let Some(spec) = find_endpoint(module, method) else {\n            return Err(ApiError::UnknownEndpoint {\n                module: module.to_string(),\n                method: method.to_string(),\n            });\n        };\n        let req = self.build_request(spec, path_params, query, body)?;\n        self.transport.execute(req)\n    }\n}",
    "/// Find an endpoint spec by `(module, method)` pair.\n#[must_use]\npub fn find_endpoint(module: &str, method: &str) -> Option<&'static ApiEndpointSpec> {\n    API_ENDPOINTS\n        .iter()\n        .find(|spec| spec.module == module && spec.method == method)\n}",
    "/// Find the first endpoint spec matching a unique TypeScript `method` name.\n#[must_use]\npub fn find_endpoint_by_method(method: &str) -> Option<&'static ApiEndpointSpec> {\n    API_ENDPOINTS.iter().find(|spec| spec.method == method)\n}",
    "/// Return every endpoint belonging to `module`.\n#[must_use]\npub fn endpoints_for_module(module: &str) -> Vec<&'static ApiEndpointSpec> {\n    API_ENDPOINTS\n        .iter()\n        .filter(|spec| spec.module == module)\n        .collect()\n}",
    "/// Return every Registration and OPD mutation endpoint marked `offline_queueable`.\n#[must_use]\npub fn offline_queueable_endpoints() -> Vec<&'static ApiEndpointSpec> {\n    API_ENDPOINTS\n        .iter()\n        .filter(|spec| spec.offline_queueable)\n        .collect()\n}\n",
  ].join("\n\n");
}

/** Resolve an `--out` or `--check` path that may point to either a `.rs` file or an output directory. */
function resolveOutputFile(target) {
  const abs = path.resolve(target);
  return abs.endsWith(".rs") ? abs : path.join(abs, "api_catalog.generated.rs");
}

/** Execute the `api-to-gpui` generator CLI (`--out`, `--check`, `--stats`, `--stdout`). */
export function main(argv) {
  const opts = { apiDir: DEFAULT_API_DIR, webSrc: DEFAULT_WEB_SRC, out: null, check: null, stats: false };
  const flagMap = { "--out": "out", "--check": "check", "--api-dir": "apiDir", "--web-src": "webSrc" };
  let i = 0;
  while (i < argv.length) {
    const flag = argv[i];
    if (flag === "--stats") {
      opts.stats = true;
      i += 1;
      continue;
    }
    if (flag === "--stdout") {
      i += 1;
      continue;
    }
    if (Object.hasOwn(flagMap, flag)) {
      if (!argv[i + 1]) throw new Error(`Missing value for ${flag}`);
      opts[flagMap[flag]] = argv[i + 1];
      i += 2;
      continue;
    }
    throw new Error(`Unknown flag: ${flag}`);
  }
  const catalog = buildApiCatalog(opts.apiDir, opts.webSrc);
  const rust = emitApiCatalogRust(catalog);
  if (opts.check) {
    const file = resolveOutputFile(opts.check);
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === rust) return 0;
    process.stderr.write(`api-to-gpui: ${file} is missing or out of date; regenerate with --out.\n`);
    return 1;
  }
  if (opts.out) {
    const file = resolveOutputFile(opts.out);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, rust, "utf8");
  }
  if (opts.stats) process.stdout.write(`${JSON.stringify(catalog.stats, null, 2)}\n`);
  else if (!opts.out) process.stdout.write(rust);
  return 0;
}

/** Return true when invoked directly as a CLI, resolving symlinks (e.g. macOS `/tmp`). */
const isDirectRun = () => { try { return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url); } };

if (isDirectRun()) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (err) { process.stderr.write(`api-to-gpui: ${err.message}\n`); process.exitCode = 1; }
}
