"use client";

import { useState } from "react";
import Link from "next/link";
import Script from "next/script";
import { Coffee, KeyRound, Phone, User } from "lucide-react";
import { t, type ContentBundle } from "@/lib/content/registry";
import { BottomSheet } from "./BottomSheet";

interface CustomerAuthScreenProps {
  businessName: string;
  tagline: string;
  pinLength: number;
  welcomeStampEnabled: boolean;
  stampsRequired: number;
  rewardPickCount?: number;
  termsHtml: string;
  termsVersion: number;
  turnstileSiteKey?: string;
  tableToken?: string;
  tableLabel?: string | null;
  content?: ContentBundle;
}

declare global {
  interface Window {
    turnstile?: {
      getResponse: () => string | undefined;
      reset: () => void;
    };
  }
}

export function CustomerAuthScreen({
  businessName,
  tagline,
  pinLength,
  welcomeStampEnabled,
  stampsRequired,
  rewardPickCount = 3,
  termsHtml,
  termsVersion,
  turnstileSiteKey,
  tableToken,
  tableLabel,
  content,
}: CustomerAuthScreenProps) {
  const [mode, setMode] = useState<"register" | "login">("register");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const turnstileToken =
        turnstileSiteKey && window.turnstile
          ? window.turnstile.getResponse()
          : undefined;

      const endpoint =
        mode === "register" ? "/api/customer/register" : "/api/customer/login";
      const payload =
        mode === "register"
          ? { name, phone, pin, acceptedTerms, turnstileToken, tableToken }
          : { phone, pin, turnstileToken };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? t(content, "msg.err_generic"));
        window.turnstile?.reset();
        return;
      }

      window.location.href = tableToken ? `/t/${tableToken}` : "/";
    } catch {
      setError(t(content, "msg.err_network"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      id="join"
      className="mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center bg-brand-bg px-4 py-6"
    >
      {turnstileSiteKey && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js"
          strategy="afterInteractive"
        />
      )}

      <div className="mb-4 text-center">
        <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-brand-brown text-brand-gold">
          <Coffee className="h-6 w-6" />
        </div>
        <h1 className="font-serif text-2xl font-bold text-brand-brown">
          {businessName}
          <span className="text-brand-caramel">.</span>
        </h1>
        <p className="text-xs text-brand-muted">{tagline}</p>
        {tableLabel && (
          <span className="mt-2 inline-block rounded-full bg-brand-sand px-3 py-0.5 text-[11px] font-semibold text-brand-brown-light">
            {tableLabel}
          </span>
        )}
      </div>

      <section className="rounded-3xl border border-brand-line bg-brand-cream p-5 shadow-lg">
        <div className="mb-4 grid grid-cols-2 rounded-full bg-brand-sand p-1">
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`min-h-[44px] rounded-full text-xs font-bold transition ${
              mode === "register"
                ? "bg-brand-brown text-brand-cream"
                : "text-brand-brown-light"
            }`}
          >
            {t(content, "auth.join_tab")}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`min-h-[44px] rounded-full text-xs font-bold transition ${
              mode === "login"
                ? "bg-brand-brown text-brand-cream"
                : "text-brand-brown-light"
            }`}
          >
            {t(content, "auth.login_tab")}
          </button>
        </div>

        <p className="mb-4 text-center text-xs text-brand-muted">
          {welcomeStampEnabled
            ? t(content, "auth.welcome_hint_bonus", {
                required: stampsRequired,
                pick: rewardPickCount,
              })
            : t(content, "auth.welcome_hint", {
                required: stampsRequired,
                pick: rewardPickCount,
              })}
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "register" && (
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-brand-brown-light">
                {t(content, "auth.name_label")}
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t(content, "auth.name_ph")}
                  className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm text-brand-text outline-none focus:border-brand-caramel"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-brand-brown-light">
              {t(content, "auth.phone_label")}
            </label>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
              <input
                type="tel"
                inputMode="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t(content, "auth.phone_ph")}
                className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm text-brand-text outline-none focus:border-brand-caramel"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-brand-brown-light">
              {t(content, "auth.pin_label", { digits: pinLength })}
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
              <input
                type="password"
                inputMode="numeric"
                pattern={`\\d{${pinLength}}`}
                required
                minLength={pinLength}
                maxLength={pinLength}
                value={pin}
                onChange={(e) =>
                  setPin(e.target.value.replace(/\D/g, "").slice(0, pinLength))
                }
                placeholder={t(content, "auth.pin_ph", { digits: pinLength })}
                className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm tracking-widest text-brand-text outline-none focus:border-brand-caramel"
              />
            </div>
          </div>

          {mode === "register" && (
            <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs text-brand-text">
              <input
                type="checkbox"
                required
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-brand-line accent-brand-brown"
              />
              <span>
                <button
                  type="button"
                  onClick={() => setTermsOpen(true)}
                  className="font-bold text-brand-brown underline"
                >
                  {t(content, "sheet.terms_title", { version: termsVersion })}
                </button>{" "}
                ·{" "}
                <Link href="/privacy" className="font-bold text-brand-brown underline">
                  {t(content, "sheet.privacy_link")}
                </Link>
              </span>
            </label>
          )}

          {turnstileSiteKey && (
            <div className="cf-turnstile pt-1" data-sitekey={turnstileSiteKey} />
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] w-full rounded-full bg-brand-caramel text-sm font-bold text-brand-brown transition hover:bg-brand-gold disabled:opacity-60"
          >
            {loading
              ? t(content, "auth.submitting")
              : mode === "register"
                ? t(content, "auth.create_btn")
                : t(content, "auth.login_btn")}
          </button>
        </form>
      </section>

      <BottomSheet
        open={termsOpen}
        onClose={() => setTermsOpen(false)}
        closeLabel={t(content, "sheet.close_label")}
        title={t(content, "sheet.terms_title", { version: termsVersion })}
      >
        <div
          className="space-y-2 text-xs leading-relaxed text-brand-text [&_li]:ml-4 [&_li]:list-disc [&_ul]:space-y-1.5"
          dangerouslySetInnerHTML={{ __html: termsHtml }}
        />
      </BottomSheet>
    </main>
  );
}
