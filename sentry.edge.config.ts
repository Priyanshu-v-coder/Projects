import * as Sentry from "@sentry/nextjs";
import { scrubSentryEvent } from "@/server/monitoring/sentry";

const dsn = process.env.SENTRY_DSN?.trim();

if (dsn) {
  Sentry.init({
    dsn,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      return scrubSentryEvent(event);
    },
  });
}
