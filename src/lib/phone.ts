import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

/**
 * Normalizes a phone number into strict E.164 format (e.g. "+919876543210").
 * Returns null if invalid.
 */
export function normalizePhoneE164(
  raw: string,
  defaultCountry: CountryCode = "IN"
): string | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;

  const parsed = parsePhoneNumberFromString(cleaned, defaultCountry);
  if (!parsed || !parsed.isValid()) {
    return null;
  }
  return parsed.number;
}

/**
 * Masks an E.164 phone number for cashier views (PII minimization), e.g. "+91 ••••••3210".
 */
export function maskPhoneE164(phoneE164: string): string {
  if (phoneE164.length <= 6) return "••••";
  const prefix = phoneE164.slice(0, 3);
  const last4 = phoneE164.slice(-4);
  return `${prefix} ••••••${last4}`;
}
