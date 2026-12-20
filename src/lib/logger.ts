const SENSITIVE_KEYS = new Set([
  "phone",
  "phonee164",
  "phone_e164",
  "pin",
  "pinhash",
  "password",
  "passwordhash",
  "token",
  "tokenhash",
  "secret",
  "totp",
  "totpsecret",
  "cookie",
  "authorization",
  "ip",
  "recoverycode",
]);

export function scrubPii(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => scrubPii(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = scrubPii(v, depth + 1);
      }
    }
    return out;
  }
  if (typeof value === "string") {
    return value
      .replace(/\+?\d{10,15}/g, "[PHONE_REDACTED]")
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL_REDACTED]");
  }
  return value;
}

export function logInfo(event: string, meta?: Record<string, unknown>) {
  console.info(
    JSON.stringify({
      level: "info",
      event,
      at: new Date().toISOString(),
      ...(meta ? (scrubPii(meta) as Record<string, unknown>) : {}),
    })
  );
}

export function logError(event: string, err: unknown, meta?: Record<string, unknown>) {
  const errInfo =
    err instanceof Error
      ? { name: err.name, message: scrubPii(err.message) }
      : { message: String(err) };
  console.error(
    JSON.stringify({
      level: "error",
      event,
      at: new Date().toISOString(),
      error: errInfo,
      ...(meta ? (scrubPii(meta) as Record<string, unknown>) : {}),
    })
  );
}
