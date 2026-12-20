"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  Coffee,
  Download,
  ExternalLink,
  FileText,
  Gift,
  KeyRound,
  LogOut,
  Menu,
  RefreshCw,
  Star,
  Trash2,
} from "lucide-react";
import { roleFetch } from "@/lib/client-csrf";
import type { BrandTheme } from "@/server/db/schema";
import { BottomSheet } from "./BottomSheet";
import { Code128Barcode } from "./Code128Barcode";

export interface CardViewData {
  customer: {
    id: string;
    name: string;
    memberCode: string;
    status: string;
    tcVersionAccepted: number;
    lifetimeStamps: number;
  };
  business: {
    name: string;
    tagline: string;
    logoUrl: string | null;
    theme: BrandTheme;
    googleReviewUrl: string;
    announcement: string | null;
  };
  settings: {
    stampsRequired: number;
    rewardPickCount: number;
    pinLength: number;
  };
  cycle: {
    id: string;
    status: "active" | "complete" | "redeemed" | "expired";
    stampsCount: number;
    stampsRequired: number;
    startedAt: string | null;
    expiresAt: string | null;
    completedAt: string | null;
    claimExpiresAt: string | null;
  } | null;
  recentlyExpired: boolean;
  pendingRedemption: {
    id: string;
    redeemCode: string;
    pickCountRequired: number;
    expiresAt: string;
    items: Array<{ id: string; itemNameSnapshot: string }>;
  } | null;
  rewardsCatalog: Array<{
    id: string;
    name: string;
    description: string | null;
    imageUrl: string | null;
  }>;
  terms: {
    version: number;
    bodyHtmlSanitized: string;
  } | null;
  requiresTermsReaccept: boolean;
  history: Array<{
    id: string;
    type: string;
    delta: number;
    localDate: string;
    createdAt: string;
  }>;
  rewardsEnjoyed: number;
}

interface Props {
  initialData: CardViewData;
  tableLabel?: string | null;
}

export function SingleScreenCard({ initialData, tableLabel }: Props) {
  const router = useRouter();
  const [data, setData] = useState<CardViewData>(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState<
    null | "rewards" | "terms" | "review" | "pick" | "account"
  >(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // PIN change form
  const [curPin, setCurPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [pinMsg, setPinMsg] = useState<string | null>(null);

  const refreshCard = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/customer/card", { cache: "no-store" });
      if (res.status === 401) {
        router.refresh();
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as CardViewData;
        setData(json);
      }
    } finally {
      setRefreshing(false);
    }
  }, [router]);

  useEffect(() => {
    const onFocus = () => void refreshCard();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshCard]);

  const firstName = data.customer.name.trim().split(/\s+/)[0] || "Guest";
  const required = data.cycle?.stampsRequired ?? data.settings.stampsRequired;
  const stamps = data.cycle?.stampsCount ?? 0;
  const isComplete = data.cycle?.status === "complete";
  const pct = Math.min(100, Math.round((stamps / required) * 100));

  const expiryIso = isComplete ? data.cycle?.claimExpiresAt : data.cycle?.expiresAt;
  const daysLeft = expiryIso
    ? Math.max(0, Math.ceil((new Date(expiryIso).getTime() - Date.now()) / 86400_000))
    : null;
  const expiryFormatted = expiryIso
    ? new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(new Date(expiryIso))
    : null;

  const isWelcomeCycle = stamps > 0 && data.rewardsEnjoyed === 0;

  async function handleConfirmPick() {
    setActionMsg(null);
    setBusy(true);
    try {
      const res = await roleFetch("customer", "/api/customer/redemptions", {
        method: "POST",
        body: JSON.stringify({ rewardItemIds: selectedIds }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionMsg(json.error ?? "Unable to create redemption");
        return;
      }
      setSelectedIds([]);
      setSheet(null);
      await refreshCard();
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelPending() {
    if (!data.pendingRedemption) return;
    setBusy(true);
    try {
      await roleFetch("customer", "/api/customer/redemptions", {
        method: "DELETE",
        body: JSON.stringify({ redemptionId: data.pendingRedemption.id }),
      });
      await refreshCard();
    } finally {
      setBusy(false);
    }
  }

  async function handleReacceptTerms() {
    setBusy(true);
    try {
      const res = await roleFetch("customer", "/api/customer/tc-accept", {
        method: "POST",
        body: JSON.stringify({}),
      });
      if (res.ok) await refreshCard();
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePin(e: React.FormEvent) {
    e.preventDefault();
    setPinMsg(null);
    const res = await roleFetch("customer", "/api/customer/pin", {
      method: "POST",
      body: JSON.stringify({ currentPin: curPin, newPin }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setPinMsg(json.error ?? "Could not update PIN");
      return;
    }
    setCurPin("");
    setNewPin("");
    setPinMsg("PIN updated successfully.");
  }

  async function handleLogout() {
    await roleFetch("customer", "/api/customer/logout", {
      method: "POST",
      body: JSON.stringify({}),
    });
    router.refresh();
    window.location.reload();
  }

  async function handleDeleteAccount() {
    if (!confirm("Permanently delete your loyalty profile and anonymize your data?")) {
      return;
    }
    await roleFetch("customer", "/api/customer/delete", {
      method: "POST",
      body: JSON.stringify({}),
    });
    window.location.href = "/";
  }

  return (
    <main className="mx-auto flex h-[100dvh] max-h-[100dvh] w-full max-w-md flex-col justify-between overflow-hidden bg-brand-bg px-3 py-2.5 text-brand-text">
      {/* 1. Compact Header */}
      <header className="flex shrink-0 items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-serif text-lg font-bold text-brand-brown">
              {data.business.name}
              <span className="text-brand-caramel">.</span>
            </span>
            {tableLabel && (
              <span className="shrink-0 rounded-full bg-brand-sand px-2 py-0.5 text-[10px] font-semibold text-brand-brown-light">
                {tableLabel}
              </span>
            )}
          </div>
          <p className="truncate text-xs text-brand-muted">
            Hi, <strong className="text-brand-brown">{firstName}</strong>
            {data.rewardsEnjoyed > 0 ? ` · ${data.rewardsEnjoyed} redeemed` : ""}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void refreshCard()}
            aria-label="Refresh card"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-brand-line bg-brand-cream text-brand-brown hover:border-brand-caramel"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => setSheet("account")}
            aria-label="Account and history menu"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-brand-line bg-brand-cream text-brand-brown hover:border-brand-caramel"
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Optional announcement */}
      {data.business.announcement && (
        <div className="shrink-0 truncate rounded-xl bg-brand-sand px-3 py-1 text-center text-[11px] font-medium text-brand-brown">
          {data.business.announcement}
        </div>
      )}

      {/* 2. 12-Stamp Card (4x3 Grid) */}
      <section
        aria-label="Digital Stamp Card"
        className="shrink-0 rounded-2xl bg-brand-brown p-3.5 text-brand-cream shadow-lg"
      >
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold uppercase tracking-wider text-brand-gold">
            {isComplete ? "Reward Unlocked" : "Digital Stamp Card"}
          </span>
          <span className="font-mono text-sm font-bold text-brand-gold">
            {stamps} / {required}
          </span>
        </div>

        {data.recentlyExpired ? (
          <div className="my-3 rounded-xl border border-dashed border-brand-caramel/60 bg-[#4a3328] p-3 text-center text-xs text-brand-gold">
            Your previous stamps expired after 2 months. A fresh card starts automatically on your next visit!
          </div>
        ) : (
          <div className="my-2.5 grid grid-cols-4 gap-2 place-items-center">
            {Array.from({ length: required }).map((_, idx) => {
              const slot = idx + 1;
              const filled = slot <= stamps;
              const isWelcome = slot === 1 && filled && isWelcomeCycle;

              return (
                <div
                  key={slot}
                  className={`flex h-9 w-9 items-center justify-center rounded-full border text-xs font-bold sm:h-11 sm:w-11 ${
                    isWelcome
                      ? "border-brand-gold bg-brand-gold text-brand-brown"
                      : filled
                        ? "border-brand-caramel bg-brand-caramel text-brand-brown"
                        : "border-[#9b795d] text-[#c8a77f]"
                  }`}
                >
                  {isWelcome ? (
                    <Star className="h-4 w-4 fill-brand-brown" />
                  ) : filled ? (
                    <Coffee className="h-4 w-4" />
                  ) : (
                    <span>{slot}</span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#654b3b]">
          <div
            className="h-full rounded-full bg-brand-caramel transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
          {isComplete ? (
            data.pendingRedemption ? (
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-semibold text-brand-gold">
                  Awaiting cashier ({data.pendingRedemption.items.length} items)
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancelPending()}
                  className="rounded-full bg-[#4a3328] px-2.5 py-0.5 text-[11px] font-semibold text-brand-cream underline"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSheet("pick")}
                className="w-full rounded-full bg-brand-caramel py-2 text-xs font-bold text-brand-brown transition hover:bg-brand-gold"
              >
                Choose your {data.settings.rewardPickCount} rewards →
              </button>
            )
          ) : (
            <span
              className={
                daysLeft !== null && daysLeft <= 7
                  ? "flex items-center gap-1 font-semibold text-amber-300"
                  : "text-[#e0cdbb]"
              }
            >
              {daysLeft !== null && daysLeft <= 7 && (
                <AlertTriangle className="h-3 w-3 shrink-0" />
              )}
              {expiryFormatted
                ? `Valid until ${expiryFormatted} (${daysLeft}d left)`
                : "Starts on your next qualifying visit"}
            </span>
          )}
        </div>
      </section>

      {/* 3. Code 128 Barcode */}
      <section className="shrink-0">
        {data.pendingRedemption ? (
          <Code128Barcode
            value={data.pendingRedemption.redeemCode}
            caption="Redemption barcode · Show cashier to claim"
            compact
          />
        ) : (
          <Code128Barcode
            value={data.customer.memberCode}
            caption="Show this to the cashier"
            compact
          />
        )}
      </section>

      {/* 4. Bottom Action Row (3 Bottom-Sheet Triggers) */}
      <nav
        aria-label="Card actions"
        className="grid shrink-0 grid-cols-3 gap-2"
      >
        <button
          type="button"
          onClick={() => setSheet("rewards")}
          className="flex h-11 items-center justify-center gap-1.5 rounded-full border border-brand-line bg-brand-cream text-xs font-semibold text-brand-brown hover:border-brand-caramel"
        >
          <Gift className="h-4 w-4 text-brand-caramel" />
          Rewards
        </button>
        <button
          type="button"
          onClick={() => setSheet("terms")}
          className="flex h-11 items-center justify-center gap-1.5 rounded-full border border-brand-line bg-brand-cream text-xs font-semibold text-brand-brown hover:border-brand-caramel"
        >
          <FileText className="h-4 w-4 text-brand-caramel" />
          Terms
        </button>
        <button
          type="button"
          onClick={() => setSheet("review")}
          className="flex h-11 items-center justify-center gap-1.5 rounded-full border border-brand-line bg-brand-cream text-xs font-semibold text-brand-brown hover:border-brand-caramel"
        >
          <Star className="h-4 w-4 text-brand-caramel" />
          Review
        </button>
      </nav>

      {/* Material Terms Update Blocker */}
      {data.requiresTermsReaccept && data.terms && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-brand-cream p-5 shadow-2xl">
            <h2 className="font-serif text-xl font-bold text-brand-brown">
              Updated Terms &amp; Conditions (v{data.terms.version})
            </h2>
            <div
              className="prose prose-sm mt-3 max-h-60 overflow-y-auto rounded-xl border border-brand-line bg-white p-3 text-xs text-brand-text"
              dangerouslySetInnerHTML={{ __html: data.terms.bodyHtmlSanitized }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleReacceptTerms()}
              className="mt-4 h-11 w-full rounded-full bg-brand-caramel text-sm font-bold text-brand-brown"
            >
              Accept Updated Terms
            </button>
          </div>
        </div>
      )}

      {/* Bottom Sheet: Rewards Catalog */}
      <BottomSheet
        open={sheet === "rewards"}
        onClose={() => setSheet(null)}
        title={`10 Reward Options (Pick ${data.settings.rewardPickCount})`}
      >
        <p className="mb-3 text-xs text-brand-muted">
          When you reach {required} stamps, pick any {data.settings.rewardPickCount} distinct items below.
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {data.rewardsCatalog.map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-3 rounded-xl border border-brand-line bg-white p-3"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-sand text-brand-brown">
                <Coffee className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-brand-brown">
                  {item.name}
                </div>
                {item.description && (
                  <div className="truncate text-[11px] text-brand-muted">
                    {item.description}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </BottomSheet>

      {/* Bottom Sheet: Choose 3 Rewards */}
      <BottomSheet
        open={sheet === "pick"}
        onClose={() => setSheet(null)}
        title={`Choose ${data.settings.rewardPickCount} Rewards (${selectedIds.length}/${data.settings.rewardPickCount})`}
      >
        <div className="space-y-2">
          {data.rewardsCatalog.map((item) => {
            const checked = selectedIds.includes(item.id);
            const disabled =
              !checked && selectedIds.length >= data.settings.rewardPickCount;

            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setSelectedIds((prev) =>
                    prev.includes(item.id)
                      ? prev.filter((id) => id !== item.id)
                      : [...prev, item.id]
                  );
                }}
                className={`flex min-h-[44px] w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                  checked
                    ? "border-brand-brown bg-brand-brown text-brand-cream"
                    : "border-brand-line bg-white text-brand-text disabled:opacity-45"
                }`}
              >
                <div>
                  <div className="font-bold">{item.name}</div>
                  {item.description && (
                    <div className={checked ? "text-brand-gold" : "text-brand-muted"}>
                      {item.description}
                    </div>
                  )}
                </div>
                {checked && <Check className="h-4 w-4 shrink-0 text-brand-gold" />}
              </button>
            );
          })}
        </div>

        {actionMsg && (
          <div className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
            {actionMsg}
          </div>
        )}

        <button
          type="button"
          disabled={
            busy || selectedIds.length !== data.settings.rewardPickCount
          }
          onClick={() => void handleConfirmPick()}
          className="mt-4 h-11 w-full rounded-full bg-brand-caramel text-sm font-bold text-brand-brown disabled:opacity-45"
        >
          {busy ? "Generating barcode..." : "Confirm Selection"}
        </button>
      </BottomSheet>

      {/* Bottom Sheet: Terms & Conditions */}
      <BottomSheet
        open={sheet === "terms"}
        onClose={() => setSheet(null)}
        title={`Terms & Conditions (v${data.terms?.version ?? 1})`}
      >
        {data.terms ? (
          <div
            className="space-y-2 text-xs leading-relaxed text-brand-text [&_li]:ml-4 [&_li]:list-disc [&_ul]:space-y-1.5"
            dangerouslySetInnerHTML={{ __html: data.terms.bodyHtmlSanitized }}
          />
        ) : null}
        <div className="mt-4 border-t border-brand-line pt-3 text-xs">
          <Link href="/privacy" className="font-semibold text-brand-brown underline">
            View Privacy Policy
          </Link>
        </div>
      </BottomSheet>

      {/* Bottom Sheet: Google Review */}
      <BottomSheet
        open={sheet === "review"}
        onClose={() => setSheet(null)}
        title="Enjoyed your visit?"
      >
        <div className="rounded-2xl bg-brand-brown p-5 text-center text-brand-cream">
          <Star className="mx-auto mb-2 h-8 w-8 fill-brand-gold text-brand-gold" />
          <p className="text-xs text-[#e1d2c4]">
            Your honest feedback helps our café team grow.
          </p>
          <a
            href={data.business.googleReviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-brand-caramel px-5 text-xs font-bold text-brand-brown"
          >
            Leave a Google Review
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <p className="mt-3 text-[11px] text-[#cbb9a9]">
            Reviews are completely independent from loyalty stamps and rewards. No reward is ever offered for a review.
          </p>
        </div>
      </BottomSheet>

      {/* Bottom Sheet: Account, History, PIN & Privacy */}
      <BottomSheet
        open={sheet === "account"}
        onClose={() => setSheet(null)}
        title="Account & History"
      >
        <div className="space-y-5 text-xs">
          <div>
            <h3 className="font-bold text-brand-brown">Recent Stamp Dates</h3>
            <div className="mt-2 max-h-40 divide-y divide-brand-line overflow-y-auto rounded-xl border border-brand-line bg-white px-3">
              {data.history.length === 0 ? (
                <p className="py-3 text-brand-muted">No stamps recorded yet.</p>
              ) : (
                data.history.map((h) => (
                  <div key={h.id} className="flex justify-between py-2">
                    <span className="capitalize">{h.type} · {h.localDate}</span>
                    <span className="font-bold">
                      {h.delta > 0 ? `+${h.delta}` : h.delta}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleChangePin} className="space-y-2 border-t border-brand-line pt-4">
            <div className="flex items-center gap-1.5 font-bold text-brand-brown">
              <KeyRound className="h-3.5 w-3.5" />
              Change {data.settings.pinLength}-Digit PIN
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={data.settings.pinLength}
                value={curPin}
                onChange={(e) => setCurPin(e.target.value.replace(/\D/g, ""))}
                placeholder="Current PIN"
                className="h-11 rounded-xl border border-brand-line bg-white px-3"
              />
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={data.settings.pinLength}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ""))}
                placeholder="New PIN"
                className="h-11 rounded-xl border border-brand-line bg-white px-3"
              />
            </div>
            {pinMsg && <p className="font-semibold text-brand-brown">{pinMsg}</p>}
            <button
              type="submit"
              className="h-11 w-full rounded-full bg-brand-brown font-bold text-brand-gold"
            >
              Update PIN
            </button>
          </form>

          <div className="grid grid-cols-2 gap-2 border-t border-brand-line pt-4">
            <a
              href="/api/customer/export"
              className="flex h-11 items-center justify-center gap-1.5 rounded-full border border-brand-line bg-white font-semibold text-brand-brown"
            >
              <Download className="h-3.5 w-3.5" />
              Export My Data
            </a>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex h-11 items-center justify-center gap-1.5 rounded-full border border-brand-line bg-white font-semibold text-brand-brown"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleDeleteAccount()}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-red-200 bg-red-50 font-semibold text-red-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete My Account &amp; Data
          </button>
        </div>
      </BottomSheet>
    </main>
  );
}
