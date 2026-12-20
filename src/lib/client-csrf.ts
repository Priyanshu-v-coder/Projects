export type ClientRole = "customer" | "cashier" | "admin";

const CSRF_COOKIE_MAP: Record<ClientRole, string> = {
  customer: "tl_cust_csrf",
  cashier: "tl_cashier_csrf",
  admin: "tl_admin_csrf",
};

export function readCsrfCookie(role: ClientRole): string {
  if (typeof document === "undefined") return "";
  const target = CSRF_COOKIE_MAP[role];
  for (const part of document.cookie.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === target) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return "";
}

export async function roleFetch(
  role: ClientRole,
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCsrfCookie(role);
    if (csrf) headers.set("x-csrf-token", csrf);
    if (!headers.has("Content-Type") && !(init.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
  }
  return fetch(url, { ...init, headers, credentials: "same-origin" });
}
