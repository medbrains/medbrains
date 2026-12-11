/** Inserts an HTML attribute right before the closing `>` or `/>` of an opening tag. */
function insertBeforeTagClose(tag: string, attribute: string): string {
  const close = tag.endsWith("/>") ? "/>" : ">";
  const prefix = tag.slice(0, tag.length - close.length).trimEnd();
  return `${prefix} ${attribute}${close === "/>" ? " />" : ">"}`;
}

/** Inserts `integrity` and normalized `crossorigin="anonymous"` into an opening HTML tag. */
function stampTag(tag: string, integrity: string): string {
  if (/\bintegrity\s*=/i.test(tag)) return tag;
  const normalized = /\bcrossorigin(?:\s*=\s*"[^"]*")?/i.test(tag)
    ? tag.replace(/\bcrossorigin(?:\s*=\s*"[^"]*")?/i, 'crossorigin="anonymous"')
    : insertBeforeTagClose(tag, 'crossorigin="anonymous"');
  return insertBeforeTagClose(normalized, `integrity="${integrity}"`);
}

/** Stamps SRI `integrity` and `crossorigin="anonymous"` on local `/assets/...` scripts and styles. */
export function injectSriAttributes(
  html: string,
  resolveAsset: (assetPath: string) => string | Uint8Array | undefined,
  hashAsset: (content: string | Uint8Array) => string,
): string {
  /** Stamps one `<script>` or stylesheet `<link>` tag when its local `/assets/` bytes exist. */
  const stamp = (tag: string, attr: "src" | "href"): string => {
    const match = new RegExp(`\\b${attr}\\s*=\\s*"(\\/?assets\\/[^"?#]+)"`, "i").exec(tag);
    const bytes = match?.[1] ? resolveAsset(match[1].replace(/^\/+/, "")) : undefined;
    return bytes === undefined ? tag : stampTag(tag, hashAsset(bytes));
  };
  return html
    .replace(/<script\b[^>]*>/gi, (t) => stamp(t, "src"))
    .replace(/<link\b[^>]*>/gi, (t) =>
      /\brel\s*=\s*"stylesheet"/i.test(t) ? stamp(t, "href") : t,
    );
}
