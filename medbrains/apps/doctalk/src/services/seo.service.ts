/**
 * Dynamic per-route SEO & privacy-indexing helper for DocTalk (docta.lk).
 * Ensures public discovery pages (`/`, `/find`, `/dr/*`) carry accurate canonical URLs
 * and metadata, while private clinical/call routes (`/call/*`, `/dashboard`, `/app`,
 * `/meet-addon`) are strictly marked `noindex, nofollow`.
 */

export type SeoRouteKey =
  | "landing"
  | "find_doctors"
  | "public_doctor"
  | "patient_call"
  | "dashboard"
  | "meet_addon";

export interface RouteSeoMeta {
  title: string;
  description: string;
  canonical: string;
  robots: string;
}

const ORIGIN = "https://docta.lk";
const INDEX_ROBOTS = "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1";
const NOINDEX_ROBOTS = "noindex, nofollow";

/** Computes factual SEO metadata and robots policy for the given DocTalk route. */
export function buildRouteSeo(
  route: SeoRouteKey,
  pathname = "/",
  doctorLabel?: string,
): RouteSeoMeta {
  const cleanPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  switch (route) {
    case "find_doctors":
      return {
        title: "Find Verified Doctors & Clinics Near You | DocTalk",
        description:
          "Browse verified clinics and doctors sorted strictly by distance and availability — zero paid rankings, zero sponsored slots, zero booking commission.",
        canonical: `${ORIGIN}/find`,
        robots: INDEX_ROBOTS,
      };
    case "public_doctor": {
      const label = doctorLabel?.trim();
      return {
        title: label
          ? `${label} — Clinic Profile & Booking | DocTalk`
          : "Verified Clinic Profile & Booking | DocTalk",
        description: label
          ? `View clinic timings, credentials, consultation fee, and direct appointment booking for ${label} on DocTalk.`
          : "View verified clinic timings, credentials, consultation fee, and direct appointment booking on DocTalk.",
        canonical: `${ORIGIN}${cleanPath.split("?")[0]}`,
        robots: INDEX_ROBOTS,
      };
    }
    case "patient_call":
      return {
        title: "Private Video Consultation Room | DocTalk",
        description: "Encrypted peer-to-peer telehealth consultation room.",
        canonical: `${ORIGIN}/`,
        robots: NOINDEX_ROBOTS,
      };
    case "dashboard":
    case "meet_addon":
      return {
        title: "DocTalk Clinic Workspace",
        description: "Private clinic telehealth and EMR workspace.",
        canonical: `${ORIGIN}/`,
        robots: NOINDEX_ROBOTS,
      };
    default:
      return {
        title: "DocTalk (docta.lk) — Telehealth, Verified Doctor Directory & Clinic Software",
        description:
          "Find verified doctors and clinics near you sorted strictly by distance with zero paid rankings. DocTalk by MedBrains gives clinics telehealth video calls, AI-assisted case sheets, e-Rx, lab orders, billing, and a zero-commission public booking page.",
        canonical: `${ORIGIN}/`,
        robots: INDEX_ROBOTS,
      };
  }
}

/** Updates or creates a `<meta>` element in `document.head`. */
function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

/** Applies computed SEO tags directly to `document.head` for the active SPA route. */
export function applyRouteSeo(route: SeoRouteKey, pathname?: string, doctorLabel?: string): void {
  if (typeof document === "undefined") return;
  const path = pathname ?? (typeof window !== "undefined" ? window.location.pathname : "/");
  const meta = buildRouteSeo(route, path, doctorLabel);
  document.title = meta.title;
  upsertMeta("name", "description", meta.description);
  upsertMeta("name", "robots", meta.robots);
  upsertMeta("property", "og:title", meta.title);
  upsertMeta("property", "og:description", meta.description);
  upsertMeta("property", "og:url", meta.canonical);
  upsertMeta("name", "twitter:title", meta.title);
  upsertMeta("name", "twitter:description", meta.description);

  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    document.head.appendChild(link);
  }
  link.setAttribute("href", meta.canonical);
}
