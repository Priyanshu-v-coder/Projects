import sanitizeHtml from "sanitize-html";
import { validateSafeUrl } from "./validators";

const ALLOWED_RICH_TAGS = ["h3", "p", "ul", "ol", "li", "strong", "em", "br", "a"];

/**
 * Strict allow-list HTML sanitizer for designated rich-text fields.
 * Used on WRITE and on RENDER.
 * Strips scripts, imgs, svgs, event handlers, style attributes, and unsafe hrefs.
 */
export function sanitizeRichText(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_RICH_TAGS,
    allowedAttributes: {
      a: ["href", "rel", "target"],
    },
    allowedSchemes: ["https", "tel", "mailto"],
    disallowedTagsMode: "discard",
    transformTags: {
      a: (_tagName, attribs): sanitizeHtml.Tag => {
        const check = validateSafeUrl(attribs.href);
        if (!check.valid || !check.sanitized) {
          return { tagName: "span", attribs: {} };
        }
        return {
          tagName: "a",
          attribs: {
            href: check.sanitized,
            rel: "noopener noreferrer",
            target: "_blank",
          },
        };
      },
    },
  });
}

/**
 * Strips all HTML tags and unsafe control characters for plain-text content entries.
 */
export function sanitizePlainText(text: string): string {
  return sanitizeHtml(text, {
    allowedTags: [],
    allowedAttributes: {},
    disallowedTagsMode: "discard",
  })
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g, "")
    .trim();
}
