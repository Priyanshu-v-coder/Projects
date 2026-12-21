"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import {
  ERROR_CODE_MESSAGE_KEYS,
  t,
  type ContentBundle,
} from "@/lib/content/registry";

interface CashierSettings {
  stampsRequired: number;
  minBillAmountPaise: number;
  currencySymbol: string;
  requireBillReference: boolean;
  cashierCanSearchByMobile: boolean;
  maskMobileForCashier: boolean;
  cashierUndoWindowMinutes: number;
}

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
  cardStatus?: string;
  stampsRequired?: number;
  minBillAmount?: number;
  minBillAmountPaise?: number;
  currencySymbol?: string;
  requireBillReference?: boolean;
  eligible?: boolean;
  blockReason?: string | null;
  blockCode?: string | null;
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
    kind: "stamp" | "rejected";
    customerName: string;
    maskedPhone: string;
    memberCode: string;
    voided: boolean;
    rejected: boolean;
    rejectReason: string | null;
    billAmountPaise: number | null;
    createdAt: string;
    canVoid: boolean;
  }>;
  recentFulfilled: Array<{
    id: string;
    kind: "redemption";
    redeemCode: string;
    customerName: string;
    maskedPhone: string;
    createdAt: string;
  }>;
  pendingRedemptions: Array<{
    id: string;
    redeemCode: string;
    customerName: string;
    maskedPhone: string;
    items: Array<{ id: string; itemNameSnapshot: string }>;
  }>;
  tables: Array<{ id: string; label: string }>;
  settings?: CashierSettings;
  content?: ContentBundle;
}

export default function CashierPosPage() {
  const router = useRouter();
  const [cashierName, setCashierName] = useState("");
  const [online, setOnline] = useState(true);
  const [tab, setTab] = useState<"stamp" | "redemptions">("stamp");
  const [query, setQuery] = useState("");
  const [billAmount, setBillAmount] = useState("");
  const [billReference, setBillReference] = useState("");
  const [tableId, setTableId] = useState("");
  const [result, setResult] = useState<CustomerSearchResult | null>(null);
  const [recent, setRecent] = useState<RecentData>({
    recentStamps: [],
    recentFulfilled: [],
    pendingRedemptions: [],
    tables: [],
  });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // One idempotency key per stamp attempt; reused on retry until success or customer switch
  const idempotencyKeyRef = useRef<{ customerId: string; key: string } | null>(
    null
  );

  const content = recent.content;
  const settings: CashierSettings = recent.settings ?? {
    stampsRequired: 12,
    minBillAmountPaise: 40000,
    currencySymbol: "₹",
    requireBillReference: false,
    cashierCanSearchByMobile: false,
    maskMobileForCashier: false,
    cashierUndoWindowMinutes: 0,
  };
  const minBillRupees = (settings.minBillAmountPaise / 100).toFixed(
    settings.minBillAmountPaise % 100 === 0 ? 0 : 2
  );

  const resolveErrorText = useCallback(
    (code: string | undefined, fallback?: string) => {
      if (code && ERROR_CODE_MESSAGE_KEYS[code]) {
        return t(content, ERROR_CODE_MESSAGE_KEYS[code]!, {
          currency: settings.currencySymbol,
          amount: minBillRupees,
        });
      }
      if (code === "SEARCH_DISABLED") return t(content, "cashier.search_disabled_err");
      return fallback ?? t(content, "msg.err_generic");
    },
    [content, minBillRupees, settings.currencySymbol]
  );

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

  const runSearch = useCallback(
    async (searchText: string) => {
      const clean = searchText.trim();
      if (!clean) return;
      setFeedback(null);
      setBusy(true);
      try {
        const res = await fetch(
          `/api/cashier/search?q=${encodeURIComponent(clean)}`,
          { cache: "no-store" }
        );
        const json = (await res.json()) as CustomerSearchResult & {
          error?: string;
          code?: string;
        };
        if (!res.ok) {
          setResult(null);
          setFeedback({
            type: "error",
            text:
              json.code === "SEARCH_DISABLED"
                ? t(content, "cashier.search_disabled_err")
                : json.error ?? t(content, "cashier.not_found_err"),
          });
          return;
        }
        setResult(json);
        if (json.customer?.id && idempotencyKeyRef.current?.customerId !== json.customer.id) {
          idempotencyKeyRef.current = {
            customerId: json.customer.id,
            key: crypto.randomUUID(),
          };
        }
        if (json.mode === "redemption") {
          setTab("redemptions");
        }
      } catch {
        setFeedback({ type: "error", text: t(content, "msg.err_network") });
      } finally {
        setBusy(false);
      }
    },
    [content]
  );

  async function handleAddStamp() {
    if (!online || !result?.customer || busy) return;
    if (!billAmount.trim()) {
      setFeedback({ type: "error", text: t(content, "msg.err_bill_required") });
      return;
    }

    if (
      !idempotencyKeyRef.current ||
      idempotencyKeyRef.current.customerId !== result.customer.id
    ) {
      idempotencyKeyRef.current = {
        customerId: result.customer.id,
        key: crypto.randomUUID(),
      };
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await roleFetch("cashier", "/api/cashier/stamp", {
        method: "POST",
        body: JSON.stringify({
          customerId: result.customer.id,
          idempotencyKey: idempotencyKeyRef.current.key,
          billAmount: billAmount.trim(),
          billReference: billReference.trim() || undefined,
          tableId: tableId || undefined,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        code?: string;
        cycle?: { stampsCount: number; stampsRequired: number };
      };
      if (!res.ok) {
        // Business rejection (4xx) is a completed attempt — mint a fresh key when cashier retries with corrected bill
        if (res.status >= 400 && res.status < 500) {
          idempotencyKeyRef.current = null;
        }
        setFeedback({
          type: "error",
          text: resolveErrorText(json.code, json.error),
        });
        await loadRecent();
        return;
      }
      if (navigator.vibrate) navigator.vibrate(50);
      setFeedback({
        type: "success",
        text: t(content, "cashier.stamp_success", {
          name: result.customer.name,
          count: json.cycle?.stampsCount ?? "",
          required: json.cycle?.stampsRequired ?? settings.stampsRequired,
        }),
      });
      idempotencyKeyRef.current = null;
      setBillAmount("");
      setBillReference("");
      setQuery("");
      setResult(null);
      await loadRecent();
    } catch {
      setFeedback({ type: "error", text: t(content, "msg.err_network") });
    } finally {
      setBusy(false);
    }
  }

  async function handleGiveRedemption(redeemCode: string) {
    if (!online || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await roleFetch(
        "cashier",
        `/api/cashier/redemptions/${encodeURIComponent(redeemCode)}/fulfill`,
        { method: "POST", body: JSON.stringify({}) }
      );
      const json = (await res.json()) as { error?: string; code?: string };
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: resolveErrorText(json.code, json.error),
        });
        return;
      }
      if (navigator.vibrate) navigator.vibrate([40, 30, 40]);
      setFeedback({
        type: "success",
        text: t(content, "cashier.reward_success", {
          required: settings.stampsRequired,
        }),
      });
      setResult(null);
      setQuery("");
      await loadRecent();
    } catch {
      setFeedback({ type: "error", text: t(content, "msg.err_network") });
    } finally {
      setBusy(false);
    }
  }

  async function handleVoid(stampEventId: string) {
    const reason = prompt(t(content, "cashier.void_reason_prompt"));
    if (!reason || reason.trim().length < 3) return;
    const res = await roleFetch("cashier", "/api/cashier/void", {
      method: "POST",
      body: JSON.stringify({ stampEventId, reason: reason.trim() }),
    });
    const json = (await res.json()) as { error?: string; code?: string };
    if (!res.ok) {
      setFeedback({
        type: "error",
        text: resolveErrorText(json.code, json.error),
      });
      return;
    }
    setFeedback({ type: "success", text: t(content, "cashier.void_success") });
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
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl overflow-x-clip bg-brand-bg px-3 py-4 text-brand-text sm:px-4">
      <header className="mb-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate font-serif text-xl font-bold text-brand-brown">
            {t(content, "cashier.title")}
          </h1>
          <p className="truncate text-xs text-brand-muted">
            {t(content, "cashier.staff_label", { name: cashierName || "..." })}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-brand-line bg-brand-cream px-3 text-xs font-semibold text-brand-brown"
        >
          <LogOut className="h-3.5 w-3.5" />
          {t(content, "cashier.sign_out_btn")}
        </button>
      </header>

      {!online && (
        <div className="mb-3 flex items-center gap-2 rounded-2xl border border-red-300 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-800">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>{t(content, "cashier.offline_banner")}</span>
        </div>
      )}

      {/* Scanner + Manual/USB Entry */}
      <section className="rounded-3xl border border-brand-line bg-brand-cream p-3.5 shadow-sm">
        <BarcodeScanner
          content={content}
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
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-brand-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                settings.cashierCanSearchByMobile
                  ? t(content, "cashier.search_mobile_ph")
                  : t(content, "cashier.search_code_ph")
              }
              className="min-h-[44px] w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-sm outline-none focus:border-brand-caramel"
            />
          </div>
          <button
            type="submit"
            disabled={busy || !online}
            className="min-h-[44px] shrink-0 rounded-xl bg-brand-caramel px-4 text-sm font-bold text-brand-brown disabled:opacity-45"
          >
            {t(content, "cashier.find_btn")}
          </button>
        </form>
      </section>

      {feedback && (
        <div
          role="status"
          className={`mt-3 flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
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
          <span className="min-w-0 break-words">{feedback.text}</span>
        </div>
      )}

      {/* Multiple matches (only reachable when mobile search is ON) */}
      {result?.mode === "multiple" && result.matches && (
        <div className="mt-3 space-y-2 rounded-2xl border border-brand-line bg-brand-cream p-3.5">
          <div className="text-xs font-bold text-brand-muted">
            {t(content, "cashier.multiple_label")}
          </div>
          {result.matches.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => void runSearch(m.memberCode)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-brand-line bg-white px-3 text-xs"
            >
              <span className="truncate font-bold">{m.name}</span>
              <span className="shrink-0 font-mono text-brand-muted">
                {m.maskedPhone}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div className="mt-3 grid grid-cols-2 rounded-full bg-brand-sand p-1">
        <button
          type="button"
          onClick={() => setTab("stamp")}
          className={`min-h-[44px] rounded-full text-xs font-bold ${
            tab === "stamp"
              ? "bg-brand-brown text-brand-cream"
              : "text-brand-brown-light"
          }`}
        >
          {t(content, "cashier.tab_stamp")}
        </button>
        <button
          type="button"
          onClick={() => setTab("redemptions")}
          className={`min-h-[44px] rounded-full text-xs font-bold ${
            tab === "redemptions"
              ? "bg-brand-brown text-brand-cream"
              : "text-brand-brown-light"
          }`}
        >
          {t(content, "cashier.tab_redemptions", {
            count: recent.pendingRedemptions.length,
          })}
        </button>
      </div>

      {tab === "stamp" && (
        <section className="mt-3 space-y-3">
          {result?.mode === "customer" && result.customer && (
            <div className="rounded-3xl bg-brand-brown p-4 text-brand-cream shadow-lg">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate font-serif text-xl">{result.customer.name}</h2>
                  <p className="break-all font-mono text-xs text-[#d2c0b0]">
                    {result.customer.maskedPhone} · {result.customer.memberCode}
                  </p>
                  <p className="mt-0.5 text-[11px] uppercase tracking-wide text-brand-gold/80">
                    {t(content, "cashier.card_status_label", {
                      status: result.cardStatus ?? result.cycle?.status ?? "none",
                    })}
                  </p>
                </div>
                <div className="shrink-0 rounded-xl bg-[#4a3328] px-3 py-1.5 text-right font-mono text-lg font-bold text-brand-gold">
                  {result.cycle?.stampsCount ?? 0} /{" "}
                  {result.stampsRequired ?? settings.stampsRequired}
                </div>
              </div>

              {result.cycle?.expiresAt && (
                <p className="mt-2 text-xs text-[#d2c0b0]">
                  {t(content, "cashier.expires_label", {
                    date: new Date(result.cycle.expiresAt).toLocaleDateString("en-IN"),
                  })}
                </p>
              )}

              {!result.eligible && result.blockReason && (
                <div className="mt-3 rounded-xl bg-red-500/20 px-3 py-2 text-xs font-bold text-red-200">
                  {result.blockReason}
                </div>
              )}

              <p className="mt-3 text-[11px] font-medium text-brand-gold">
                {t(content, "cashier.min_bill_hint", {
                  currency: result.currencySymbol ?? settings.currencySymbol,
                  amount: minBillRupees,
                })}
              </p>

              <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  inputMode="decimal"
                  value={billAmount}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (/^\d*\.?\d{0,2}$/.test(v)) {
                      setBillAmount(v);
                      idempotencyKeyRef.current = null;
                    }
                  }}
                  placeholder={t(content, "cashier.bill_amount_ph", {
                    currency: result.currencySymbol ?? settings.currencySymbol,
                  })}
                  className="min-h-[44px] w-full rounded-xl bg-[#4a3328] px-3 text-sm text-white placeholder-[#cbb9a9] outline-none"
                />
                {(result.requireBillReference ?? settings.requireBillReference) ? (
                  <input
                    type="text"
                    value={billReference}
                    onChange={(e) => setBillReference(e.target.value)}
                    placeholder={t(content, "cashier.bill_ref_ph")}
                    className="min-h-[44px] w-full rounded-xl bg-[#4a3328] px-3 text-sm text-white placeholder-[#cbb9a9] outline-none"
                  />
                ) : (
                  <select
                    value={tableId}
                    onChange={(e) => setTableId(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl bg-[#4a3328] px-3 text-xs text-white outline-none"
                  >
                    <option value="">{t(content, "cashier.table_opt_label")}</option>
                    {recent.tables.map((tbl) => (
                      <option key={tbl.id} value={tbl.id}>
                        {tbl.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <button
                type="button"
                disabled={!online || busy || !result.eligible}
                onClick={() => void handleAddStamp()}
                className="mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-brand-caramel text-base font-bold text-brand-brown transition hover:bg-brand-gold disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-5 w-5" />
                {busy
                  ? t(content, "cashier.submitting_btn")
                  : t(content, "cashier.add_stamp_btn")}
              </button>
            </div>
          )}

          {/* Today's Activity (this cashier) */}
          <div className="rounded-3xl border border-brand-line bg-brand-cream p-3.5">
            <h3 className="font-serif text-base font-bold text-brand-brown">
              {t(content, "cashier.recent_heading")}
            </h3>
            <div className="mt-2 divide-y divide-brand-line">
              {recent.recentStamps.length === 0 &&
              recent.recentFulfilled.length === 0 ? (
                <p className="py-3 text-xs text-brand-muted">
                  {t(content, "cashier.recent_empty")}
                </p>
              ) : (
                <>
                  {recent.recentStamps.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-bold text-brand-brown">
                          {s.customerName}{" "}
                          <span className="font-mono font-normal text-brand-muted">
                            {s.maskedPhone}
                          </span>
                        </div>
                        <div className="text-[11px] text-brand-muted">
                          {new Date(s.createdAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {s.billAmountPaise != null
                            ? ` · ${settings.currencySymbol}${(s.billAmountPaise / 100).toFixed(2)}`
                            : ""}
                          {s.rejected ? ` · ${t(content, "cashier.rejected_label")}` : ""}
                          {s.voided ? ` · ${t(content, "cashier.voided_label")}` : ""}
                        </div>
                      </div>
                      {settings.cashierUndoWindowMinutes > 0 && s.canVoid && (
                        <button
                          type="button"
                          onClick={() => void handleVoid(s.id)}
                          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-3 font-semibold text-red-700"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {t(content, "cashier.undo_btn")}
                        </button>
                      )}
                    </div>
                  ))}
                  {recent.recentFulfilled.map((rf) => (
                    <div
                      key={rf.id}
                      className="flex items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-bold text-emerald-800">
                          {rf.customerName}{" "}
                          <span className="font-mono font-normal text-brand-muted">
                            {rf.redeemCode}
                          </span>
                        </div>
                        <div className="text-[11px] text-brand-muted">
                          {new Date(rf.createdAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          · {t(content, "cashier.redeemed_label")}
                        </div>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </section>
      )}

      {tab === "redemptions" && (
        <section className="mt-3 space-y-3">
          {result?.mode === "redemption" && result.redemption && (
            <div className="rounded-3xl bg-brand-brown p-4 text-brand-cream shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-bold text-brand-gold">
                  {result.redemption.redeemCode}
                </span>
                <span className="rounded-full bg-[#4a3328] px-3 py-0.5 text-xs uppercase text-brand-gold">
                  {result.redemption.status}
                </span>
              </div>
              <h2 className="mt-1 break-words font-serif text-lg">
                {result.customer?.name} · {result.customer?.maskedPhone}
              </h2>
              <ul className="mt-3 space-y-1.5 text-xs">
                {result.redemption.items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center gap-2 rounded-xl bg-[#4a3328] px-3 py-2"
                  >
                    <Gift className="h-3.5 w-3.5 shrink-0 text-brand-gold" />
                    <span className="break-words">{item.itemNameSnapshot}</span>
                  </li>
                ))}
              </ul>
              {result.redemption.status === "pending" && (
                <button
                  type="button"
                  disabled={!online || busy}
                  onClick={() =>
                    void handleGiveRedemption(result.redemption!.redeemCode)
                  }
                  className="mt-3 min-h-[48px] w-full rounded-full bg-emerald-500 text-sm font-bold text-white hover:bg-emerald-600 disabled:opacity-45"
                >
                  {t(content, "cashier.give_reset_btn")}
                </button>
              )}
            </div>
          )}

          <div className="rounded-3xl border border-brand-line bg-brand-cream p-3.5">
            <h3 className="font-serif text-base font-bold text-brand-brown">
              {t(content, "cashier.pending_heading")}
            </h3>
            {recent.pendingRedemptions.length === 0 ? (
              <p className="mt-2 text-xs text-brand-muted">
                {t(content, "cashier.pending_empty")}
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {recent.pendingRedemptions.map((pr) => (
                  <div
                    key={pr.id}
                    className="rounded-2xl border border-brand-line bg-white p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-bold text-brand-brown">
                        {pr.customerName} ({pr.maskedPhone})
                      </span>
                      <span className="font-mono font-bold text-brand-caramel">
                        {pr.redeemCode}
                      </span>
                    </div>
                    <div className="mt-1.5 break-words text-brand-muted">
                      {t(content, "cashier.items_label", {
                        items: pr.items.map((i) => i.itemNameSnapshot).join(", "),
                      })}
                    </div>
                    <button
                      type="button"
                      disabled={!online || busy}
                      onClick={() => void handleGiveRedemption(pr.redeemCode)}
                      className="mt-2.5 min-h-[44px] w-full rounded-full bg-emerald-600 font-bold text-white hover:bg-emerald-700 disabled:opacity-45"
                    >
                      {t(content, "cashier.give_reward_btn")}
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
