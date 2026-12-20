"use client";

import { useState } from "react";
import Link from "next/link";
import Script from "next/script";
import { ArrowRight, Coffee, KeyRound, Phone, User } from "lucide-react";
import { BottomSheet } from "./BottomSheet";

interface CustomerAuthScreenProps {
  businessName: string;
  tagline: string;
  pinLength: number;
  welcomeStampEnabled: boolean;
  stampsRequired: number;
  termsHtml: string;
  termsVersion: number;
  turnstileSiteKey?: string;
  tableToken?: string;
  tableLabel?: string | null;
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
  termsHtml,
  termsVersion,
  turnstileSiteKey,
  tableToken,
  tableLabel,
}: CustomerAuthScreenProps) {
  const [mode, setMode] = useState<"register" | "login">("register");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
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
        setError(json.error ?? "Authentication failed");
        window.turnstile?.reset();
        return;
      }

      window.location.href = "/";
    } catch {
      setError("Network error. Please retry.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center bg-brand-bg px-4 py-6">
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
        <p className="text-xs text-brand-muted">
          {tagline}
          {tableLabel ? ` · ${tableLabel}` : ""}
        </p>
      </div>

      <div className="rounded-3xl border border-brand-line bg-brand-cream p-5 shadow-xl sm:p-6">
        <div className="mb-4 grid grid-cols-2 rounded-full bg-brand-sand p-1">
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`h-10 rounded-full text-xs font-bold transition ${
              mode === "register"
                ? "bg-brand-brown text-brand-cream"
                : "text-brand-brown-light"
            }`}
          >
            Join Card
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`h-10 rounded-full text-xs font-bold transition ${
              mode === "login"
                ? "bg-brand-brown text-brand-cream"
                : "text-brand-brown-light"
            }`}
          >
            Member Login
          </button>
        </div>

        <p className="mb-4 text-xs text-brand-muted">
          {mode === "register"
            ? `Collect ${stampsRequired} stamps for 3 rewards.${welcomeStampEnabled ? " Includes 1 welcome stamp!" : ""}`
            : `Sign in with your mobile number and ${pinLength}-digit PIN.`}
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "register" && (
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase text-brand-brown-light">
                Your Name
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-caramel"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-brand-brown-light">
              Mobile Number
            </label>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
              <input
                type="tel"
                inputMode="numeric"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit mobile number"
                className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-caramel"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase text-brand-brown-light">
              {pinLength}-Digit PIN
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
              <input
                type="password"
                inputMode="numeric"
                maxLength={pinLength}
                pattern={`\\d{${pinLength}}`}
                required
                value={pin}
                onChange={(e) =>
                  setPin(e.target.value.replace(/\D/g, "").slice(0, pinLength))
                }
                placeholder={`${pinLength} digits`}
                className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm tracking-widest outline-none focus:border-brand-caramel"
              />
            </div>
          </div>

          {mode === "register" && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-brand-bg p-2.5 text-xs text-brand-text">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-brand-brown"
              />
              <span>
                I accept the{" "}
                <button
                  type="button"
                  onClick={() => setShowTerms(true)}
                  className="font-bold text-brand-brown underline"
                >
                  Terms &amp; Conditions (v{termsVersion})
                </button>{" "}
                and{" "}
                <Link href="/privacy" className="font-bold text-brand-brown underline">
                  Privacy Policy
                </Link>
                .
              </span>
            </label>
          )}

          {turnstileSiteKey && (
            <div className="cf-turnstile" data-sitekey={turnstileSiteKey} />
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-brand-caramel text-sm font-bold text-brand-brown transition hover:bg-brand-gold disabled:opacity-60"
          >
            <span>
              {loading
                ? "Please wait..."
                : mode === "register"
                  ? "Create My Stamp Card"
                  : "Open My Card"}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {mode === "login" && (
          <p className="mt-3 text-center text-[11px] text-brand-muted">
            Forgot PIN? Ask our counter cashier or manager to reset it after quick verification.
          </p>
        )}
      </div>

      <BottomSheet
        open={showTerms}
        onClose={() => setShowTerms(false)}
        title={`Terms & Conditions (v${termsVersion})`}
      >
        <div
          className="space-y-2 text-xs leading-relaxed text-brand-text [&_li]:ml-4 [&_li]:list-disc [&_ul]:space-y-1.5"
          dangerouslySetInnerHTML={{ __html: termsHtml }}
        />
      </BottomSheet>
    </main>
  );
}
