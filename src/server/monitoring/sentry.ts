import type { ErrorEvent } from "@sentry/nextjs";
import { scrubPii } from "@/lib/logger";

export function scrubSentryEvent(event: ErrorEvent): ErrorEvent | null {
  if (event.user) {
    event.user = {
      id: event.user.id ? "[USER_ID]" : undefined,
    };
  }

  if (event.request) {
    if (event.request.headers) {
      const cleanHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(event.request.headers)) {
        const lower = k.toLowerCase();
        if (lower === "cookie" || lower === "authorization" || lower === "x-csrf-token") {
          cleanHeaders[k] = "[REDACTED]";
        } else {
          cleanHeaders[k] = String(scrubPii(v));
        }
      }
      event.request.headers = cleanHeaders;
    }
    if (event.request.cookies) {
      event.request.cookies = { redacted: "[REDACTED]" };
    }
    if (event.request.data !== undefined) {
      event.request.data = scrubPii(event.request.data);
    }
    if (event.request.query_string) {
      event.request.query_string = String(scrubPii(event.request.query_string));
    }
  }

  if (event.message) {
    event.message = String(scrubPii(event.message));
  }
  if (event.extra) {
    event.extra = scrubPii(event.extra) as Record<string, unknown>;
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((b) => ({
      ...b,
      message: b.message ? String(scrubPii(b.message)) : b.message,
      data: b.data ? (scrubPii(b.data) as Record<string, unknown>) : b.data,
    }));
  }
  if (event.exception?.values) {
    event.exception.values = event.exception.values.map((ex) => ({
      ...ex,
      value: ex.value ? String(scrubPii(ex.value)) : ex.value,
      stacktrace: ex.stacktrace?.frames
        ? {
            ...ex.stacktrace,
            frames: ex.stacktrace.frames.map((frame) => ({
              ...frame,
              context_line: undefined,
              pre_context: undefined,
              post_context: undefined,
              vars: frame.vars ? (scrubPii(frame.vars) as Record<string, unknown>) : frame.vars,
            })),
          }
        : ex.stacktrace,
    }));
  }

  return event;
}
