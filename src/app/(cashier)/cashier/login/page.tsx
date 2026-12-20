"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Lock, ShieldCheck, User } from "lucide-react";

export default function CashierLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/cashier/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Invalid credentials");
        return;
      }
      router.push("/cashier");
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
          Cashier Counter Login
        </h1>
        <p className="mt-1 text-center text-xs text-brand-muted">
          Sign in with your individual staff account to issue stamps and rewards.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-brand-brown-light">
              Username
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="cashier1"
                className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-caramel"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-brand-brown-light">
              Password
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter staff password"
                className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-caramel"
              />
            </div>
          </div>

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
            {loading ? "Signing in..." : "Open Cashier Counter"}
          </button>
        </form>
      </div>
    </main>
  );
}
