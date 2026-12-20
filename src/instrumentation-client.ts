const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();

if (dsn) {
  void Promise.all([
    import("@sentry/nextjs"),
    import("@/server/monitoring/sentry"),
  ]).then(([Sentry, { scrubSentryEvent }]) => {
    Sentry.init({
      dsn,
      tracesSampleRate: 0.1,
      beforeSend(event) {
        return scrubSentryEvent(event);
      },
    });
  });
}
