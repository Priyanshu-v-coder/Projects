import crypto from "crypto";

// Crockford Base32 alphabet (excludes I, L, O, U to avoid visual ambiguity)
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function computeCheckChar(payload: string): string {
  let sum = 0;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charAt(i);
    const val = CROCKFORD.indexOf(ch);
    if (val === -1) {
      throw new Error(`Invalid Crockford character: ${ch}`);
    }
    sum = (sum * 31 + val + i + 1) % 32;
  }
  return CROCKFORD.charAt(sum);
}

/**
 * Generates a 10-character cryptographically random Crockford Base32 member code
 * (9 random characters + 1 Mod-32 check digit) suitable for Code 128 barcodes.
 */
export function generateMemberCode(): string {
  const bytes = crypto.randomBytes(9);
  let body = "";
  for (let i = 0; i < 9; i++) {
    body += CROCKFORD.charAt((bytes[i] ?? 0) % 32);
  }
  return body + computeCheckChar(body);
}

/**
 * Normalizes and validates a Crockford Base32 member code check digit.
 */
export function normalizeCrockfordInput(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
}

export function isValidMemberCode(raw: string): boolean {
  const clean = normalizeCrockfordInput(raw);
  if (clean.length !== 10) return false;
  const body = clean.slice(0, 9);
  const check = clean.slice(9);
  for (const ch of body) {
    if (!CROCKFORD.includes(ch)) return false;
  }
  return computeCheckChar(body) === check;
}

/**
 * Generates a short-lived redemption barcode token: RDM + 7 random Crockford chars + check digit (11 chars total).
 */
export function generateRedeemCode(): string {
  const bytes = crypto.randomBytes(7);
  let body = "";
  for (let i = 0; i < 7; i++) {
    body += CROCKFORD.charAt((bytes[i] ?? 0) % 32);
  }
  return `RDM${body}${computeCheckChar(body)}`;
}

export function isValidRedeemCode(raw: string): boolean {
  const clean = normalizeCrockfordInput(raw);
  if (clean.length !== 11 || !clean.startsWith("RDM")) return false;
  const body = clean.slice(3, 10);
  const check = clean.slice(10);
  for (const ch of body) {
    if (!CROCKFORD.includes(ch)) return false;
  }
  return computeCheckChar(body) === check;
}

/**
 * Generates a cryptographically random opaque token (256-bit default) for sessions & table QR codes.
 */
export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString("base64url");
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}
