const MAX_URL_LENGTH = 500;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]+/g;
const ALLOWED_PROTOCOLS = new Set(["https:", "tel:", "mailto:"]);

export interface UrlValidationResult {
  valid: boolean;
  sanitized?: string;
  reason?: string;
}

/**
 * Strictly validates owner-entered URLs using the standard URL parser.
 * Allows ONLY https:, tel:, mailto: (incl. https://wa.me/...).
 * Blocks javascript:, data:, vbscript:, http:, protocol-relative //,
 * whitespace/control-char obfuscation, percent-encoded schemes, and >500 chars.
 */
export function validateSafeUrl(raw: string | undefined | null): UrlValidationResult {
  if (raw === undefined || raw === null) {
    return { valid: false, reason: "URL is required" };
  }
  if (raw.length > MAX_URL_LENGTH) {
    return { valid: false, reason: `URL exceeds maximum length of ${MAX_URL_LENGTH}` };
  }

  // Strip ASCII control chars & trim outer whitespace (defeats " \n\tJaVaScRiPt:")
  const stripped = raw.replace(CONTROL_CHAR_RE, "").trim();
  if (!stripped) {
    return { valid: false, reason: "URL cannot be empty" };
  }

  // Reject protocol-relative URLs like "//evil.com"
  if (stripped.startsWith("//")) {
    return { valid: false, reason: "Protocol-relative URLs are not allowed" };
  }

  // Decode percent-encoding once/twice to catch encoded scheme obfuscation (e.g. java%73cript:)
  let decoded = stripped;
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // malformed encoding -> still verify below
  }
  const lowerDecoded = decoded.replace(CONTROL_CHAR_RE, "").trim().toLowerCase();
  if (
    lowerDecoded.startsWith("javascript:") ||
    lowerDecoded.startsWith("data:") ||
    lowerDecoded.startsWith("vbscript:") ||
    lowerDecoded.startsWith("//")
  ) {
    return { valid: false, reason: "Unsafe URL scheme is blocked" };
  }

  let parsed: URL;
  try {
    parsed = new URL(stripped);
  } catch {
    return { valid: false, reason: "Invalid URL format" };
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return {
      valid: false,
      reason: `Disallowed URL protocol "${parsed.protocol}". Only https:, tel:, and mailto: are permitted.`,
    };
  }

  // For https:, require a valid hostname
  if (parsed.protocol === "https:" && !parsed.hostname) {
    return { valid: false, reason: "HTTPS URL must include a hostname" };
  }

  return { valid: true, sanitized: parsed.toString() };
}

const TEMPLATE_VAR_RE = /\{([a-zA-Z0-9_]+)\}/g;

export function extractTemplateVars(text: string): string[] {
  const vars = new Set<string>();
  let match: RegExpExecArray | null;
  TEMPLATE_VAR_RE.lastIndex = 0;
  while ((match = TEMPLATE_VAR_RE.exec(text)) !== null) {
    if (match[1]) vars.add(match[1]);
  }
  return Array.from(vars);
}

export function validateTemplateVariables(
  text: string,
  allowedVars: string[]
): { valid: boolean; unknownVars: string[] } {
  const allowed = new Set(allowedVars);
  const found = extractTemplateVars(text);
  const unknownVars = found.filter((v) => !allowed.has(v));
  return { valid: unknownVars.length === 0, unknownVars };
}

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const norm = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * norm[0]! + 0.7152 * norm[1]! + 0.0722 * norm[2]!;
}

export function calculateContrastRatio(hexA: string, hexB: string): number {
  const rgbA = hexToRgb(hexA);
  const rgbB = hexToRgb(hexB);
  if (!rgbA || !rgbB) return 0;
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}
