import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROBOTS = path.resolve(import.meta.dirname, "../../public/robots.txt");

describe("robots.txt", () => {
  const lines = readFileSync(ROBOTS, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  it("keeps every crawler out of a hospital site and names no sitemap", () => {
    // Only the marketing website is indexed; a hospital app is a sign-in page and records.
    expect(lines).toEqual(["User-agent: *", "Disallow: /"]);
  });
});
