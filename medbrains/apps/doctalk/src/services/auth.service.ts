/**
 * Typed HTTP auth, CSRF token storage, and self-serve clinic onboarding service
 * for api.docta.lk / MedBrains server.
 */

const CSRF_KEY = "doctalk_csrf_token";
let memoryCsrfToken = "";

/** Reads the cached CSRF token for authenticated cross-subdomain mutations. */
export function getCsrfToken(): string {
  if (memoryCsrfToken) return memoryCsrfToken;
  try {
    return typeof sessionStorage !== "undefined" ? (sessionStorage.getItem(CSRF_KEY) ?? "") : "";
  } catch {
    return "";
  }
}

/** Saves the CSRF token returned by /api/auth/login or /api/auth/refresh. */
export function setCsrfToken(token: string): void {
  memoryCsrfToken = token;
  try {
    if (typeof sessionStorage !== "undefined") {
      if (token) sessionStorage.setItem(CSRF_KEY, token);
      else sessionStorage.removeItem(CSRF_KEY);
    }
  } catch {
    // Ignore storage restriction errors in sandboxed/test contexts.
  }
}

/** Builds JSON + CSRF headers for authenticated MedBrains API requests. */
export function buildAuthHeaders(contentType = "application/json"): Record<string, string> {
  const headers: Record<string, string> = {};
  if (contentType) headers["Content-Type"] = contentType;
  const csrf = getCsrfToken();
  if (csrf) headers["X-CSRF-Token"] = csrf;
  return headers;
}

/**
 * Resolves the effective API base URL. When running on docta.lk / app.docta.lk and targeting
 * https://api.docta.lk, returns "" (same-origin /api/* via Cloudflare Worker proxy) so HttpOnly
 * cookies and /api/auth/refresh receive Sec-Fetch-Site: same-origin natively.
 */
export function resolveApiBase(serverBase: string): string {
  const cleanBase = serverBase.trim().replace(/\/+$/, "");
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    const isDoctaHost = host === "docta.lk" || host === "app.docta.lk" || host === "www.docta.lk";
    if (isDoctaHost && (!cleanBase || cleanBase === "https://api.docta.lk")) {
      return "";
    }
  }
  return cleanBase;
}

/** Attempts to refresh the HttpOnly access_token cookie via /api/auth/refresh. */
export async function refreshAuthSession(serverBase: string): Promise<boolean> {
  const cleanBase = resolveApiBase(serverBase);
  try {
    const res = await fetch(`${cleanBase}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: buildAuthHeaders("application/json"),
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { csrf_token?: string } | null;
    if (data?.csrf_token) setCsrfToken(data.csrf_token);
    return true;
  } catch {
    return false;
  }
}

/**
 * Authenticated fetch wrapper that sends HttpOnly cookies + X-CSRF-Token and
 * transparently refreshes expired 15-minute access tokens once on HTTP 401.
 */
export async function authFetch(
  serverBase: string,
  path: string,
  options: { method?: string; contentType?: string; body?: BodyInit | null } = {},
): Promise<Response> {
  const cleanBase = resolveApiBase(serverBase);
  const method = options.method ?? "GET";
  const contentType = options.contentType ?? "";
  const url = `${cleanBase}${path}`;

  const first = await fetch(url, {
    method,
    credentials: "include",
    headers: buildAuthHeaders(contentType),
    body: options.body,
  });
  if (first.status !== 401) return first;

  const refreshed = await refreshAuthSession(serverBase);
  if (!refreshed) return first;

  return fetch(url, {
    method,
    credentials: "include",
    headers: buildAuthHeaders(contentType),
    body: options.body,
  });
}

export interface ClinicRegistrationPayload {
  hospitalName: string;
  hospitalCode: string;
  hospitalType: "standalone_clinic" | "polyclinic" | "general_hospital";
  adminUsername: string;
  adminEmail: string;
  adminPassword: string;
  adminFullName: string;
  countryCode: string;
  specialtySystem: string;
}

export interface ClinicRegistrationResult {
  tenant_id: string;
  user_id: string;
  role: string;
  trial_ends_at: string | null;
}

/** Registers a new isolated clinic tenant on the MedBrains / DocTalk server. */
export async function registerClinicOnServer(
  serverBase: string,
  payload: ClinicRegistrationPayload,
): Promise<ClinicRegistrationResult> {
  const cleanBase = resolveApiBase(serverBase);
  const res = await fetch(`${cleanBase}/api/onboarding/init`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      hospital_name: payload.hospitalName,
      hospital_code: payload.hospitalCode,
      hospital_type: payload.hospitalType,
      admin_username: payload.adminUsername,
      admin_email: payload.adminEmail,
      admin_password: payload.adminPassword,
      admin_full_name: payload.adminFullName,
      country_code: payload.countryCode,
      specialty_system: payload.specialtySystem,
      plan: { beds: 6, staff_users: 5, imaging: false, placement: "shared_cloud" },
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail.slice(0, 120)}` : ""}`);
  }
  return (await res.json()) as ClinicRegistrationResult;
}

/** Authenticates an existing clinic user against a MedBrains / DocTalk server and caches CSRF. */
export async function signInToServer(
  serverBase: string,
  username: string,
  password: string,
  hospitalCode?: string,
  turnstileToken?: string,
): Promise<void> {
  const cleanBase = resolveApiBase(serverBase);
  const body: Record<string, string> = { username, password };
  const trimmedCode = hospitalCode?.trim();
  if (trimmedCode) {
    body.hospital_code = trimmedCode.toUpperCase();
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (turnstileToken?.trim()) {
    headers["X-Turnstile-Token"] = turnstileToken.trim();
  }
  const res = await fetch(`${cleanBase}/api/auth/login`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json().catch(() => null)) as { csrf_token?: string } | null;
  if (data?.csrf_token) {
    setCsrfToken(data.csrf_token);
  }
}

export interface AuthSessionStatus {
  authenticated: boolean;
  username?: string;
  role?: string;
  tenantCode?: string;
}

/** Verifies whether the current browser has a valid cloud session (auto-refreshing once on 401). */
export async function verifyAuthSession(serverBase: string): Promise<AuthSessionStatus> {
  try {
    const res = await authFetch(serverBase, "/api/auth/me", { method: "GET" });
    if (!res.ok) return { authenticated: false };
    const data = (await res.json().catch(() => null)) as {
      username?: string;
      role?: string;
      tenant_code?: string;
      user?: { username?: string; role?: string };
    } | null;
    return {
      authenticated: true,
      username: data?.username ?? data?.user?.username,
      role: data?.role ?? data?.user?.role,
      tenantCode: data?.tenant_code,
    };
  } catch {
    return { authenticated: false };
  }
}

/** Signs out on the server (clearing HttpOnly session cookies) and wipes cached CSRF state. */
export async function signOutFromServer(serverBase: string): Promise<void> {
  const cleanBase = resolveApiBase(serverBase);
  try {
    await fetch(`${cleanBase}/api/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: buildAuthHeaders("application/json"),
    });
  } catch {
    // Clear local CSRF state even if the network is offline.
  } finally {
    setCsrfToken("");
  }
}
