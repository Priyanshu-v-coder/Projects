"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          totpCode: needsTotp && !useRecovery ? totpCode : undefined,
          recoveryCode: needsTotp && useRecovery ? recoveryCode : undefined,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        requireTotp?: boolean;
        totpEnabled?: boolean;
        mustChangePassword?: boolean;
      };
      if (!res.ok) {
        if (json.requireTotp) {
          setNeedsTotp(true);
        }
        setError(json.error ?? "Sign in failed");
        return;
      }

      if (!json.totpEnabled || json.mustChangePassword) {
        router.push("/admin/settings");
      } else {
        router.push("/admin");
      }
      router.refresh();
    } catch {
      setError("Network error. Please retry.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center bg-brand-bg px-4 py-8">
      <div className="rounded-3xl border border-brand-line bg-brand-cream p-7 shadow-xl">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-brown text-brand-gold">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <h1 className="text-center font-serif text-2xl font-bold text-brand-brown">
          Owner Sign In
        </h1>
        <p className="mt-1 text-center text-xs text-brand-muted">
          Protected with Argon2id + TOTP Two-Factor Authentication.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-brand-brown-light">
              Owner Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@example.com"
                className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-caramel"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-brand-brown-light">
              Password (12+ chars)
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
              <input
                type="password"
                required
                minLength={12}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-caramel"
              />
            </div>
          </div>

          {needsTotp && (
            <div className="rounded-2xl border border-brand-line bg-brand-bg p-3.5">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-bold text-brand-brown">
                  {useRecovery ? "Enter Recovery Code" : "Authenticator 6-Digit Code"}
                </span>
                <button
                  type="button"
                  onClick={() => setUseRecovery((p) => !p)}
                  className="text-brand-brown-light underline"
                >
                  {useRecovery ? "Use Authenticator" : "Use recovery code"}
                </button>
              </div>
              {useRecovery ? (
                <input
                  type="text"
                  required
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value)}
                  placeholder="XXXX-XXXX"
                  className="h-11 w-full rounded-xl border border-brand-line bg-white px-3 font-mono text-sm uppercase"
                />
              ) : (
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="6-digit code"
                  className="h-11 w-full rounded-xl border border-brand-line bg-white px-3 font-mono text-sm tracking-widest"
                />
              )}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-brand-brown text-sm font-bold text-brand-gold transition hover:bg-brand-brown-light disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            {loading ? "Verifying..." : "Sign In to Owner Console"}
          </button>
        </form>
      </div>
    </main>
  );
}
