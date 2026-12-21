"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Save, Shield } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { roleFetch } from "@/lib/client-csrf";

export default function AdminSettingsPage() {
  const router = useRouter();
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Business + Settings fields
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [googleReviewUrl, setGoogleReviewUrl] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [defaultCountry, setDefaultCountry] = useState("IN");
  const [currency, setCurrency] = useState("INR");
  const [stampsRequired, setStampsRequired] = useState(12);
  const [rewardPickCount, setRewardPickCount] = useState(3);
  const [expiryMonths, setExpiryMonths] = useState(2);
  const [claimWindowDays, setClaimWindowDays] = useState(30);
  const [welcomeStampEnabled, setWelcomeStampEnabled] = useState(true);
  const [minStampGapMinutes, setMinStampGapMinutes] = useState(60);
  const [maxStampsPerDay, setMaxStampsPerDay] = useState(1);
  const [minBillAmount, setMinBillAmount] = useState(0);
  const [pinLength, setPinLength] = useState<4 | 6>(6);
  const [blocklistText, setBlocklistText] = useState("");
  const [theme, setTheme] = useState<Record<string, string>>({});

  // Terms editor
  const [termsHtml, setTermsHtml] = useState("");
  const [termsVersion, setTermsVersion] = useState(1);
  const [isMaterialChange, setIsMaterialChange] = useState(true);

  // 2FA & Password
  const [onboardingRequired, setOnboardingRequired] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [curPw, setCurPw] = useState("");
  const [newPw, setNewPw] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/settings", { cache: "no-store" });
    if (res.status === 401) {
      router.replace("/admin/login");
      return;
    }
    if (res.status === 403) {
      setOnboardingRequired(true);
      setLoaded(true);
      return;
    }
    if (res.ok) {
      setOnboardingRequired(false);
      const json = (await res.json()) as {
        business: {
          name: string;
          tagline: string;
          googleReviewUrl: string;
          announcement: string | null;
          timezone: string;
          defaultCountry: string;
          currency: string;
          theme: Record<string, string>;
        };
        settings: {
          stampsRequired: number;
          rewardPickCount: number;
          expiryMonths: number;
          claimWindowDays: number;
          welcomeStampEnabled: boolean;
          minStampGapMinutes: number;
          maxStampsPerDay: number;
          minBillAmount: string;
          pinLength: 4 | 6;
          staffPhoneBlocklist: string[];
        };
        terms: { version: number; bodyHtmlSanitized: string } | null;
      };

      setName(json.business.name);
      setTagline(json.business.tagline);
      setGoogleReviewUrl(json.business.googleReviewUrl);
      setAnnouncement(json.business.announcement ?? "");
      setTimezone(json.business.timezone);
      setDefaultCountry(json.business.defaultCountry);
      setCurrency(json.business.currency);
      setTheme(json.business.theme);

      setStampsRequired(json.settings.stampsRequired);
      setRewardPickCount(json.settings.rewardPickCount);
      setExpiryMonths(json.settings.expiryMonths);
      setClaimWindowDays(json.settings.claimWindowDays);
      setWelcomeStampEnabled(json.settings.welcomeStampEnabled);
      setMinStampGapMinutes(json.settings.minStampGapMinutes);
      setMaxStampsPerDay(json.settings.maxStampsPerDay);
      setMinBillAmount(Number(json.settings.minBillAmount));
      setPinLength(json.settings.pinLength);
      setBlocklistText(json.settings.staffPhoneBlocklist.join(", "));

      if (json.terms) {
        setTermsHtml(json.terms.bodyHtmlSanitized);
        setTermsVersion(json.terms.version);
      }
      setLoaded(true);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const blocklist = blocklistText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const res = await roleFetch("admin", "/api/admin/settings", {
      method: "PATCH",
      body: JSON.stringify({
        name,
        tagline,
        googleReviewUrl,
        announcement: announcement || null,
        timezone,
        defaultCountry,
        currency,
        stampsRequired,
        rewardPickCount,
        expiryMonths,
        claimWindowDays,
        welcomeStampEnabled,
        minStampGapMinutes,
        maxStampsPerDay,
        minBillAmount,
        pinLength,
        staffPhoneBlocklist: blocklist,
        theme,
      }),
    });
    const json = (await res.json()) as { error?: string };
    setMsg(res.ok ? "Settings updated." : json.error ?? "Failed to save");
  }

  async function publishTerms(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await roleFetch("admin", "/api/admin/settings", {
      method: "PATCH",
      body: JSON.stringify({ kind: "terms", bodyHtml: termsHtml, isMaterialChange }),
    });
    const json = (await res.json()) as { version?: number; error?: string };
    if (res.ok) {
      setTermsVersion(json.version ?? termsVersion + 1);
      setMsg(`Published Terms & Conditions v${json.version}.`);
    } else {
      setMsg(json.error ?? "Failed to publish terms");
    }
  }

  async function initTotp() {
    const res = await roleFetch("admin", "/api/admin/totp", {
      method: "POST",
      body: JSON.stringify({ action: "init_totp" }),
    });
    const json = (await res.json()) as { qrDataUrl?: string; secret?: string };
    if (json.qrDataUrl) setQrDataUrl(json.qrDataUrl);
    if (json.secret) setTotpSecret(json.secret);
  }

  async function confirmTotp(e: React.FormEvent) {
    e.preventDefault();
    const res = await roleFetch("admin", "/api/admin/totp", {
      method: "POST",
      body: JSON.stringify({ action: "confirm_totp", code: totpCode }),
    });
    const json = (await res.json()) as { recoveryCodes?: string[]; error?: string };
    if (res.ok && json.recoveryCodes) {
      setRecoveryCodes(json.recoveryCodes);
      setQrDataUrl(null);
      setTotpSecret(null);
      setMsg("2FA enabled! Save your recovery codes now.");
      await load();
    } else {
      setMsg(json.error ?? "Invalid 2FA code");
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    const res = await roleFetch("admin", "/api/admin/totp", {
      method: "POST",
      body: JSON.stringify({
        action: "change_password",
        currentPassword: curPw,
        newPassword: newPw,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (res.ok) {
      setCurPw("");
      setNewPw("");
      setMsg("Owner password updated.");
      await load();
    } else {
      setMsg(json.error ?? "Failed to update password");
    }
  }

  if (!loaded) {
    return (
      <AdminShell title="Settings">
        <div className="text-sm text-brand-muted">Loading settings...</div>
      </AdminShell>
    );
  }

  if (onboardingRequired) {
    return (
      <AdminShell
        title="Security Setup Required"
        subtitle="Change your initial password and enable Two-Factor Authentication before continuing"
      >
        {msg && (
          <div className="mb-4 rounded-xl border border-brand-line bg-brand-sand px-4 py-2.5 text-xs font-semibold text-brand-brown">
            {msg}
          </div>
        )}
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={changePassword}
            className="space-y-3 rounded-3xl border border-brand-line bg-brand-cream p-6 text-xs"
          >
            <h2 className="font-serif text-lg font-bold text-brand-brown">
              1. Change Owner Password
            </h2>
            <input
              type="password"
              required
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              placeholder="Current password"
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
            <input
              type="password"
              required
              minLength={12}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password (12+ chars)"
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
            <button
              type="submit"
              className="h-10 rounded-full bg-brand-brown px-5 font-bold text-brand-gold"
            >
              Update Password
            </button>
          </form>

          <div className="space-y-3 rounded-3xl border border-brand-line bg-brand-cream p-6 text-xs">
            <h2 className="flex items-center gap-1.5 font-serif text-lg font-bold text-brand-brown">
              <Shield className="h-4 w-4" /> 2. Enable Two-Factor Authentication
            </h2>
            <button
              type="button"
              onClick={() => void initTotp()}
              className="h-10 rounded-full bg-brand-brown px-4 font-bold text-brand-gold"
            >
              Generate / Reset 2FA QR
            </button>
            {qrDataUrl && (
              <form onSubmit={confirmTotp} className="space-y-2 pt-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrDataUrl} alt="TOTP QR" className="h-40 w-40 rounded-xl border bg-white p-2" />
                {totpSecret && (
                  <div className="rounded-lg bg-white px-3 py-1.5 font-mono text-[11px] text-brand-brown">
                    Key: <span data-testid="totp-secret">{totpSecret}</span>
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    className="h-10 rounded-xl border border-brand-line bg-white px-3"
                  />
                  <button
                    type="submit"
                    className="h-10 rounded-full bg-brand-caramel px-4 font-bold text-brand-brown"
                  >
                    Verify &amp; Enable
                  </button>
                </div>
              </form>
            )}
            {recoveryCodes.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 font-mono">
                <div className="mb-1 font-sans font-bold text-amber-900">
                  Save these one-time recovery codes:
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {recoveryCodes.map((c) => (
                    <span key={c}>{c}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </AdminShell>
    );
  }

  return (
    <AdminShell title="Settings & Security" subtitle="White-label branding, loyalty rules, T&C, and 2FA">
      {msg && (
        <div className="mb-4 rounded-xl border border-brand-line bg-brand-sand px-4 py-2.5 text-xs font-semibold text-brand-brown">
          {msg}
        </div>
      )}

      <div className="space-y-6">
        <form
          onSubmit={saveSettings}
          className="grid gap-4 rounded-3xl border border-brand-line bg-brand-cream p-6 text-xs sm:grid-cols-2"
        >
          <h2 className="font-serif text-lg font-bold text-brand-brown sm:col-span-2">
            Brand &amp; Loyalty Rules
          </h2>

          <label className="space-y-1">
            <span className="font-bold">Brand Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Tagline</span>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Google Reviews URL</span>
            <input
              type="url"
              value={googleReviewUrl}
              onChange={(e) => setGoogleReviewUrl(e.target.value)}
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Customer Announcement (Optional)</span>
            <input
              type="text"
              value={announcement}
              onChange={(e) => setAnnouncement(e.target.value)}
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
          </label>

          <label className="space-y-1">
            <span className="font-bold">Stamps Required (6–20)</span>
            <input
              type="number"
              min={6}
              max={20}
              value={stampsRequired}
              onChange={(e) => setStampsRequired(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Reward Pick Count (1–5)</span>
            <input
              type="number"
              min={1}
              max={5}
              value={rewardPickCount}
              onChange={(e) => setRewardPickCount(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Cycle Expiry (Months)</span>
            <input
              type="number"
              min={1}
              max={24}
              value={expiryMonths}
              onChange={(e) => setExpiryMonths(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Cooldown Gap (Minutes)</span>
            <input
              type="number"
              min={0}
              value={minStampGapMinutes}
              onChange={(e) => setMinStampGapMinutes(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">PIN Length (4 or 6)</span>
            <select
              value={pinLength}
              onChange={(e) => setPinLength(Number(e.target.value) as 4 | 6)}
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            >
              <option value={6}>6 digits (Recommended)</option>
              <option value={4}>4 digits</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-bold">Staff Phone Blocklist (comma-separated E.164)</span>
            <input
              type="text"
              value={blocklistText}
              onChange={(e) => setBlocklistText(e.target.value)}
              placeholder="+919876543210"
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
          </label>

          <label className="flex items-center gap-2 sm:col-span-2">
            <input
              type="checkbox"
              checked={welcomeStampEnabled}
              onChange={(e) => setWelcomeStampEnabled(e.target.checked)}
              className="h-4 w-4 accent-brand-brown"
            />
            <span className="font-bold">Grant 1 Welcome Stamp on New Registration</span>
          </label>

          <div className="sm:col-span-2">
            <button
              type="submit"
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-brand-brown px-5 font-bold text-brand-gold"
            >
              <Save className="h-4 w-4" /> Save Settings
            </button>
          </div>
        </form>

        {/* Versioned Terms & Conditions Editor */}
        <form
          onSubmit={publishTerms}
          className="space-y-3 rounded-3xl border border-brand-line bg-brand-cream p-6 text-xs"
        >
          <h2 className="font-serif text-lg font-bold text-brand-brown">
            Terms &amp; Conditions Editor (Current: v{termsVersion})
          </h2>
          <textarea
            rows={7}
            value={termsHtml}
            onChange={(e) => setTermsHtml(e.target.value)}
            className="w-full rounded-2xl border border-brand-line bg-white p-3 font-mono text-[11px]"
          />
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={isMaterialChange}
              onChange={(e) => setIsMaterialChange(e.target.checked)}
            />
            <span>Material change (require existing customers to re-accept)</span>
          </label>
          <button
            type="submit"
            className="h-10 rounded-full bg-brand-caramel px-5 font-bold text-brand-brown"
          >
            Publish Version v{termsVersion + 1}
          </button>
        </form>

        {/* Admin 2FA & Password */}
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3 rounded-3xl border border-brand-line bg-brand-cream p-6 text-xs">
            <h2 className="flex items-center gap-1.5 font-serif text-lg font-bold text-brand-brown">
              <Shield className="h-4 w-4" /> Two-Factor Authentication (TOTP)
            </h2>
            <button
              type="button"
              onClick={() => void initTotp()}
              className="h-10 rounded-full bg-brand-brown px-4 font-bold text-brand-gold"
            >
              Generate / Reset 2FA QR
            </button>
            {qrDataUrl && (
              <form onSubmit={confirmTotp} className="space-y-2 pt-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrDataUrl} alt="TOTP QR" className="h-40 w-40 rounded-xl border bg-white p-2" />
                {totpSecret && (
                  <div className="rounded-lg bg-white px-3 py-1.5 font-mono text-[11px] text-brand-brown">
                    Key: <span data-testid="totp-secret">{totpSecret}</span>
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    className="h-10 rounded-xl border border-brand-line bg-white px-3"
                  />
                  <button
                    type="submit"
                    className="h-10 rounded-full bg-brand-caramel px-4 font-bold text-brand-brown"
                  >
                    Verify &amp; Enable
                  </button>
                </div>
              </form>
            )}
            {recoveryCodes.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 font-mono">
                <div className="mb-1 font-sans font-bold text-amber-900">
                  Save these one-time recovery codes:
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {recoveryCodes.map((c) => (
                    <span key={c}>{c}</span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={changePassword}
            className="space-y-3 rounded-3xl border border-brand-line bg-brand-cream p-6 text-xs"
          >
            <h2 className="font-serif text-lg font-bold text-brand-brown">
              Change Admin Password
            </h2>
            <input
              type="password"
              required
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              placeholder="Current password"
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
            <input
              type="password"
              required
              minLength={12}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password (12+ chars)"
              className="h-10 w-full rounded-xl border border-brand-line bg-white px-3"
            />
            <button
              type="submit"
              className="h-10 rounded-full bg-brand-brown px-5 font-bold text-brand-gold"
            >
              Update Password
            </button>
          </form>
        </div>
      </div>
    </AdminShell>
  );
}
