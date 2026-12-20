import { sha256Hex } from "@/lib/codes/crockford";
import { getEnv } from "@/server/config/env";

/**
 * Verifies same-origin for state-changing requests (CSRF defense layer 1).
 */
export function verifyRequestOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const allowedOrigin = new URL(getEnv().appUrl).origin;

  if (!origin) {
    // Allow requests without Origin only if Sec-Fetch-Site is same-origin or none (curl/tests)
    const secFetchSite = req.headers.get("sec-fetch-site");
    if (!secFetchSite || secFetchSite === "same-origin" || secFetchSite === "none") {
      return true;
    }
    return false;
  }

  if (origin === allowedOrigin) return true;
  if (host) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Verifies double-submit CSRF token header against stored session CSRF hash (CSRF defense layer 2).
 */
export function verifySessionCsrf(req: Request, expectedCsrfHash: string): boolean {
  const headerToken = req.headers.get("x-csrf-token");
  if (!headerToken) return false;
  return sha256Hex(headerToken) === expectedCsrfHash;
}
