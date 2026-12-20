"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  CheckCircle2,
  Gift,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  WifiOff,
} from "lucide-react";
import { BarcodeScanner } from "@/components/cashier/BarcodeScanner";
import { roleFetch } from "@/lib/client-csrf";

interface CustomerSearchResult {
  mode: "customer" | "redemption" | "multiple";
  customer?: {
    id: string;
    name: string;
    maskedPhone: string;
    memberCode: string;
    status: string;
  } | null;
  matches?: Array<{
    id: string;
    name: string;
    maskedPhone: string;
    memberCode: string;
    status: string;
  }>;
  cycle?: {
    id: string;
    status: string;
    stampsCount: number;
    stampsRequired: number;
    expiresAt: string | null;
  } | null;
  stampsRequired?: number;
  minBillAmount?: number;
  eligible?: boolean;
  blockReason?: string | null;
  pendingRedemption?: {
    id: string;
    redeemCode: string;
    status: string;
    items: Array<{ id: string; itemNameSnapshot: string }>;
  } | null;
  redemption?: {
    id: string;
    redeemCode: string;
    status: string;
    items: Array<{ id: string; itemNameSnapshot: string }>;
  };
}

interface RecentData {
  recentStamps: Array<{
    id: string;
    customerName: string;
    maskedPhone: string;
    memberCode: string;
    voided: boolean;
    createdAt: string;
    canVoid: boolean;
  }>;
  pendingRedemptions: Array<{
    id: string;
    redeemCode: string;
    customerName: string;
    maskedPhone: string;
    items: Array<{ id: string; itemNameSnapshot: string }>;
  }>;
  tables: Array<{ id: string; label: string }>;
}

export default function CashierPosPage() {
  const router = useRouter();
  const [cashierName, setCashierName] = useState("");
  const [online, setOnline] = useState(true);
  const [tab, setTab] = useState<"stamp" | "redemptions">("stamp");
  const [query, setQuery] = useState("");
  const [billAmount, setBillAmount] = useState("");
  const [tableId, setTableId] = useState("");
  const [result, setResult] = useState<CustomerSearchResult | null>(null);
  const [recent, setRecent] = useState<RecentData>({
    recentStamps: [],
    pendingRedemptions: [],
    tables: [],
  });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadRecent = useCallback(async () => {
    const res = await fetch("/api/cashier/recent", { cache: "no-store" });
    if (res.status === 401 || res.status === 403) {
      router.replace("/cashier/login");
      return;
    }
    if (res.ok) {
      setRecent((await res.json()) as RecentData);
    }
  }, [router]);

  useEffect(() => {
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    async function init() {
      const authRes = await fetch("/api/cashier/login", { cache: "no-store" });
      if (!authRes.ok) {
        router.replace("/cashier/login");
        return;
      }
      const authJson = (await authRes.json()) as { cashier: { name: string } };
      setCashierName(authJson.cashier.name);
      await loadRecent();
    }
    void init();

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [loadRecent, router]);

  const runSearch = useCallback(async (searchText: string) => {
    const clean = searchText.trim();
    if (!clean) return;
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/cashier/search?q=${encodeURIComponent(clean)}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as CustomerSearchResult & { error?: string };
      if (!res.ok) {
        setResult(null);
        setFeedback({ type: "error", text: json.error ?? "Not found" });
        return;
      }
      setResult(json);
      if (json.mode === "redemption") {
        setTab("redemptions");
      }
    } finally {
      setBusy(false);
    }
  }, []);

  async function handleAddStamp() {
    if (!online || !result?.customer) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await roleFetch("cashier", "/api/cashier/stamp", {
        method: "POST",
        body: JSON.stringify({
          customerId: result.customer.id,
          idempotencyKey: crypto.randomUUID(),
          billAmount: billAmount ? Number(billAmount) : undefined,
          tableId: tableId || undefined,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        cycle?: { stampsCount: number; stampsRequired: number };
      };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error ?? "Stamp blocked" });
        await runSearch(result.customer.memberCode);
        return;
      }
      if (navigator.vibrate) navigator.vibrate(50);
      setFeedback({
        type: "success",
        text: `Stamp added! ${result.customer.name} is now ${json.cycle?.stampsCount ?? ""}/${json.cycle?.stampsRequired ?? 12}.`,
      });
      setBillAmount("");
      setQuery("");
      setResult(null);
      await loadRecent();
    } finally {
      setBusy(false);
    }
  }

  async function handleGiveRedemption(redeemCode: string) {
    if (!online) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await roleFetch(
        "cashier",
        `/api/cashier/redemptions/${encodeURIComponent(redeemCode)}/fulfill`,
        { method: "POST", body: JSON.stringify({}) }
      );
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ type: "error", text: json.error ?? "Unable to fulfill reward" });
        return;
      }
      if (navigator.vibrate) navigator.vibrate([40, 30, 40]);
      setFeedback({
        type: "success",
        text: "Reward given! Card reset to 0/12 for the next cycle.",
      });
      setResult(null);
      setQuery("");
      await loadRecent();
    } finally {
      setBusy(false);
    }
  }

  async function handleVoid(stampEventId: string) {
    const reason = prompt("Reason for voiding this stamp?");
    if (!reason || reason.trim().length < 3) return;
    const res = await roleFetch("cashier", "/api/cashier/void", {
      method: "POST",
      body: JSON.stringify({ stampEventId, reason: reason.trim() }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: json.error ?? "Void failed" });
      return;
    }
    setFeedback({ type: "success", text: "Stamp voided successfully." });
    await loadRecent();
  }

  async function handleLogout() {
    await roleFetch("cashier", "/api/cashier/login", {
      method: "DELETE",
      body: JSON.stringify({}),
    });
    router.push("/cashier/login");
  }

  return (
    <main className="mx-auto min-h-[100dvh] max-w-2xl bg-brand-bg px-4 py-5 text-brand-text">
      <header className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h1 className="font-serif text-xl font-bold text-brand-brown">
            Cashier Counter
          </h1>
          <p className="text-xs text-brand-muted">Staff: {cashierName || "..."}</p>
        </div>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="flex h-11 items-center gap-1.5 rounded-full border border-brand-line bg-brand-cream px-4 text-xs font-semibold text-brand-brown"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </header>

      {!online && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-bold text-red-800">
          <WifiOff className="h-4 w-4 shrink-0" />
          Offline: Stamping and redemptions are disabled until connection returns.
        </div>
      )}

      {/* Search + Camera Scanner (supports USB/Bluetooth keyboard wedge on Enter) */}
      <section className="rounded-3xl border border-brand-line bg-brand-cream p-4 shadow-sm">
        <BarcodeScanner
          onDetected={(code) => {
            setQuery(code);
            void runSearch(code);
          }}
        />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
          className="mt-3 flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Scan USB barcode or search phone / last 4 / name"
              className="h-11 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-caramel"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="h-11 rounded-xl bg-brand-caramel px-4 text-sm font-bold text-brand-brown"
          >
            Find
          </button>
        </form>
      </section>

      {feedback && (
        <div
          className={`mt-4 flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <Ban className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Multiple matches */}
      {result?.mode === "multiple" && result.matches && (
        <div className="mt-4 space-y-2 rounded-2xl border border-brand-line bg-brand-cream p-4">
          <div className="text-xs font-bold text-brand-muted">
            Select matching customer:
          </div>
          {result.matches.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => void runSearch(m.memberCode)}
              className="flex h-11 w-full items-center justify-between rounded-xl border border-brand-line bg-white px-3 text-xs"
            >
              <span className="font-bold">{m.name}</span>
              <span className="font-mono text-brand-muted">{m.maskedPhone}</span>
            </button>
          ))}
        </div>
      )}

      {/* Tabs: Stamp vs Redemptions */}
      <div className="mt-4 grid grid-cols-2 rounded-full bg-brand-sand p-1">
        <button
          type="button"
          onClick={() => setTab("stamp")}
          className={`h-10 rounded-full text-xs font-bold ${
            tab === "stamp" ? "bg-brand-brown text-brand-cream" : "text-brand-brown-light"
          }`}
        >
          Add Stamp
        </button>
        <button
          type="button"
          onClick={() => setTab("redemptions")}
          className={`h-10 rounded-full text-xs font-bold ${
            tab === "redemptions"
              ? "bg-brand-brown text-brand-cream"
              : "text-brand-brown-light"
          }`}
        >
          Redemptions ({recent.pendingRedemptions.length})
        </button>
      </div>

      {tab === "stamp" && (
        <section className="mt-4 space-y-4">
          {result?.mode === "customer" && result.customer && (
            <div className="rounded-3xl bg-brand-brown p-5 text-brand-cream shadow-lg">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-serif text-2xl">{result.customer.name}</h2>
                  <p className="font-mono text-xs text-[#d2c0b0]">
                    {result.customer.maskedPhone} · {result.customer.memberCode}
                  </p>
                </div>
                <div className="rounded-xl bg-[#4a3328] px-3 py-1.5 text-right font-mono text-lg font-bold text-brand-gold">
                  {result.cycle?.stampsCount ?? 0} / {result.stampsRequired ?? 12}
                </div>
              </div>

              {result.cycle?.expiresAt && (
                <p className="mt-2 text-xs text-[#d2c0b0]">
                  Cycle expires{" "}
                  {new Date(result.cycle.expiresAt).toLocaleDateString("en-IN")}
                </p>
              )}

              {!result.eligible && result.blockReason && (
                <div className="mt-3 rounded-xl bg-red-500/20 px-3 py-2 text-xs font-bold text-red-200">
                  {result.blockReason}
                </div>
              )}

              <div className="mt-4 grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={billAmount}
                  onChange={(e) => setBillAmount(e.target.value)}
                  placeholder="Bill amount (optional)"
                  className="h-11 rounded-xl bg-[#4a3328] px-3 text-xs text-white placeholder-[#cbb9a9] outline-none"
                />
                <select
                  value={tableId}
                  onChange={(e) => setTableId(e.target.value)}
                  className="h-11 rounded-xl bg-[#4a3328] px-3 text-xs text-white outline-none"
                >
                  <option value="">Table (optional)</option>
                  {recent.tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={!online || busy || !result.eligible}
                onClick={() => void handleAddStamp()}
                className="mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-full bg-brand-caramel text-base font-bold text-brand-brown transition hover:bg-brand-gold disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-5 w-5" />
                Add Stamp
              </button>
            </div>
          )}

          {/* My recent stamps (10-min undo) */}
          <div className="rounded-3xl border border-brand-line bg-brand-cream p-4">
            <h3 className="font-serif text-base font-bold text-brand-brown">
              My Recent Stamps (Undo within 10 min)
            </h3>
            <div className="mt-2 divide-y divide-brand-line">
              {recent.recentStamps.length === 0 ? (
                <p className="py-3 text-xs text-brand-muted">No recent stamps yet.</p>
              ) : (
                recent.recentStamps.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-bold text-brand-brown">
                        {s.customerName}{" "}
                        <span className="font-mono font-normal text-brand-muted">
                          ({s.maskedPhone})
                        </span>
                      </div>
                      <div className="text-[11px] text-brand-muted">
                        {new Date(s.createdAt).toLocaleTimeString("en-IN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {s.voided ? " · VOIDED" : ""}
                      </div>
                    </div>
                    {s.canVoid && (
                      <button
                        type="button"
                        onClick={() => void handleVoid(s.id)}
                        className="inline-flex h-9 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-3 font-semibold text-red-700"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Undo
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      )}

      {tab === "redemptions" && (
        <section className="mt-4 space-y-3">
          {result?.mode === "redemption" && result.redemption && (
            <div className="rounded-3xl bg-brand-brown p-5 text-brand-cream shadow-lg">
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-bold text-brand-gold">
                  {result.redemption.redeemCode}
                </span>
                <span className="rounded-full bg-[#4a3328] px-3 py-0.5 text-xs uppercase text-brand-gold">
                  {result.redemption.status}
                </span>
              </div>
              <h2 className="mt-1 font-serif text-xl">
                {result.customer?.name} ({result.customer?.maskedPhone})
              </h2>
              <ul className="mt-3 space-y-1.5 text-xs">
                {result.redemption.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center gap-2 rounded-xl bg-[#4a3328] px-3 py-2"
                  >
                    <Gift className="h-3.5 w-3.5 text-brand-gold" />
                    {item.itemNameSnapshot}
                  </li>
                ))}
              </ul>
              {result.redemption.status === "pending" && (
                <button
                  type="button"
                  disabled={!online || busy}
                  onClick={() => void handleGiveRedemption(result.redemption!.redeemCode)}
                  className="mt-4 h-12 w-full rounded-full bg-emerald-500 text-sm font-bold text-white hover:bg-emerald-600 disabled:opacity-45"
                >
                  Give Reward &amp; Reset Card
                </button>
              )}
            </div>
          )}

          <div className="rounded-3xl border border-brand-line bg-brand-cream p-4">
            <h3 className="font-serif text-base font-bold text-brand-brown">
              Pending Customer Redemptions
            </h3>
            {recent.pendingRedemptions.length === 0 ? (
              <p className="mt-2 text-xs text-brand-muted">No pending redemptions.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {recent.pendingRedemptions.map((pr) => (
                  <div
                    key={pr.id}
                    className="rounded-2xl border border-brand-line bg-white p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-brand-brown">
                        {pr.customerName} ({pr.maskedPhone})
                      </span>
                      <span className="font-mono font-bold text-brand-caramel">
                        {pr.redeemCode}
                      </span>
                    </div>
                    <div className="mt-1.5 text-brand-muted">
                      Items: {pr.items.map((i) => i.itemNameSnapshot).join(", ")}
                    </div>
                    <button
                      type="button"
                      disabled={!online || busy}
                      onClick={() => void handleGiveRedemption(pr.redeemCode)}
                      className="mt-2.5 h-10 w-full rounded-full bg-emerald-600 font-bold text-white hover:bg-emerald-700 disabled:opacity-45"
                    >
                      Give Reward
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
