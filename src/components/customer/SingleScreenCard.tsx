"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  Check,
  Coffee,
  Download,
  ExternalLink,
  FileText,
  Gift,
  LogOut,
  Menu,
  RefreshCw,
  ShoppingBag,
  Star,
  Trash2,
} from "lucide-react";
import { roleFetch } from "@/lib/client-csrf";
import { t, type ContentBundle } from "@/lib/content/registry";
import { BottomSheet } from "./BottomSheet";
import { MemberCodeDisplay } from "./MemberCodeDisplay";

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
    googleReviewUrl: string;
    menuMode?: "link" | "pdf" | "list";
    menuUrl?: string | null;
    swiggyUrl?: string | null;
    announcement: string | null;
  };
  settings: {
    stampsRequired: number;
    rewardPickCount: number;
    pinLength: number;
    customerCodeType?: "code128" | "qr";
    showTransactionHistory?: boolean;
    newCardMode?: "customer_requests" | "automatic_on_next_visit";
    welcomeStampEnabled?: boolean;
  };
  content?: ContentBundle;
  cycle: {
    id: string;
    status: "active" | "complete" | "redeemed" | "expired";
    stampsCount: number;
    stampsRequired: number;
    startedAt: string | null;
    expiresAt: string | null;
    claimExpiresAt: string | null;
  } | null;
  recentlyExpired: boolean;
  pendingRedemption: {
    id: string;
    redeemCode: string;
    pickCountRequired?: number;
    status?: string;
    expiresAt: string;
    items: Array<{ id: string; rewardItemId?: string; itemNameSnapshot: string }>;
  } | null;
  rewardsCatalog: Array<{
    id: string;
    name: string;
    description: string | null;
    imageUrl: string | null;
    sortOrder: number;
  }>;
  terms: {
    version: number;
    bodyHtmlSanitized: string;
    isMaterialChange?: boolean;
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

type SheetKind =
  | null
  | "rewards"
  | "menu"
  | "swiggy"
  | "pick"
  | "terms"
  | "review"
  | "account";

export function SingleScreenCard({
  initialData,
  tableLabel,
}: {
  initialData: CardViewData;
  tableLabel?: string | null;
}) {
  const router = useRouter();
  const [data, setData] = useState<CardViewData>(initialData);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");

  const content = data.content;
  const stamps = data.cycle?.stampsCount ?? 0;
  const required = data.cycle?.stampsRequired ?? data.settings.stampsRequired;
  const pct = Math.min(100, Math.round((stamps / Math.max(1, required)) * 100));
  const isComplete = data.cycle?.status === "complete" || stamps >= required;
  const isDeactivated = data.customer.status !== "active";
  const isExpiredState = !isDeactivated && data.recentlyExpired && !data.cycle;
  const isAutoNewCard = data.settings.newCardMode === "automatic_on_next_visit";
  const codeType = data.settings.customerCodeType ?? "code128";
  const flags = content?.flags ?? {};

  const showHistory =
    (data.settings.showTransactionHistory ?? true) &&
    (flags.show_transaction_history ?? true);
  const showMenuBtn = flags.show_menu_button ?? true;
  const showSwiggyBtn = flags.show_swiggy_button ?? true;
  const showReviewBtn = flags.show_review_button ?? true;
  const showAnnouncement =
    Boolean(data.business.announcement) && (flags.show_announcement_banner ?? true);

  const firstName = data.customer.name.trim().split(/\s+/)[0] || data.customer.name;

  const expiryIso =
    isComplete && data.cycle?.claimExpiresAt
      ? data.cycle.claimExpiresAt
      : data.cycle?.expiresAt;
  const daysLeft = expiryIso
    ? Math.max(0, Math.ceil((new Date(expiryIso).getTime() - Date.now()) / 86400_000))
    : null;
  const expiryFormatted = expiryIso
    ? new Date(expiryIso).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

  const closeLabel = t(content, "sheet.close_label");
  const isWelcomeCycle =
    Boolean(data.settings.welcomeStampEnabled) &&
    data.history.some((h) => h.type === "welcome");

  async function refreshCard() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/customer/card", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        router.refresh();
        return;
      }
      if (res.ok) {
        setData((await res.json()) as CardViewData);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleConfirmPick() {
    if (selectedIds.length !== data.settings.rewardPickCount) return;
    setBusy(true);
    setActionMsg(null);
    try {
      const res = await roleFetch("customer", "/api/customer/redemptions", {
        method: "POST",
        body: JSON.stringify({ rewardItemIds: selectedIds }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionMsg(json.error ?? t(content, "msg.err_generic"));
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

  async function handleGetNewCard() {
    setBusy(true);
    setActionMsg(null);
    try {
      const res = await roleFetch("customer", "/api/customer/new-card", {
        method: "POST",
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok && res.status !== 409) {
        setActionMsg(json.error ?? t(content, "msg.err_new_card_failed"));
        return;
      }
      await refreshCard();
    } catch {
      setActionMsg(t(content, "msg.err_network"));
    } finally {
      setBusy(false);
    }
  }

  async function handleAcceptTerms() {
    if (!data.terms) return;
    setBusy(true);
    try {
      await roleFetch("customer", "/api/customer/tc-accept", {
        method: "POST",
        body: JSON.stringify({ version: data.terms.version }),
      });
      await refreshCard();
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setActionMsg(null);
    try {
      const res = await roleFetch("customer", "/api/customer/pin", {
        method: "POST",
        body: JSON.stringify({ currentPin, newPin }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionMsg(json.error ?? t(content, "msg.err_generic"));
        return;
      }
      setCurrentPin("");
      setNewPin("");
      setActionMsg(t(content, "msg.err_pin_updated"));
    } finally {
      setBusy(false);
    }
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
    await roleFetch("customer", "/api/customer/delete", {
      method: "POST",
      body: JSON.stringify({}),
    });
    window.location.href = "/";
  }

  const visibleBottomCount =
    2 + (showMenuBtn ? 1 : 0) + (showSwiggyBtn ? 1 : 0) + (showReviewBtn ? 1 : 0);
  const navGridClass =
    visibleBottomCount === 5
      ? "grid-cols-5"
      : visibleBottomCount === 4
        ? "grid-cols-4"
        : visibleBottomCount === 3
          ? "grid-cols-3"
          : "grid-cols-2";

  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col justify-between gap-2 overflow-x-clip bg-brand-bg px-3 py-2 text-brand-text">
      {/* 1. Compact Header */}
      <header className="flex shrink-0 items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-serif text-base font-bold text-brand-brown">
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
            {t(content, "card.greeting", { firstName })}
            {data.rewardsEnjoyed > 0
              ? ` ${t(content, "card.redeemed_suffix", { count: data.rewardsEnjoyed })}`
              : ""}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void refreshCard()}
            aria-label={t(content, "card.refresh_aria")}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-brand-line bg-brand-cream text-brand-brown hover:border-brand-caramel"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => setSheet("account")}
            aria-label={t(content, "card.menu_aria")}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-brand-line bg-brand-cream text-brand-brown hover:border-brand-caramel"
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>
      </header>

      {showAnnouncement && (
        <div className="shrink-0 truncate rounded-xl bg-brand-sand px-3 py-1 text-center text-[11px] font-medium text-brand-brown">
          {data.business.announcement}
        </div>
      )}

      {/* 2. 12-Stamp Card (4x3 fluid grid) */}
      <section
        aria-label={t(content, "card.title")}
        className="shrink-0 rounded-2xl bg-brand-brown p-3 text-brand-cream shadow-lg"
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate font-semibold uppercase tracking-wider text-brand-gold">
            {isComplete ? t(content, "card.reward_unlocked") : t(content, "card.title")}
          </span>
          <span className="shrink-0 font-mono text-sm font-bold text-brand-gold">
            {stamps} / {required}
          </span>
        </div>

        {isDeactivated ? (
          <div className="my-3 rounded-xl border border-dashed border-red-300/60 bg-[#4a3328] p-3 text-center text-xs text-red-100">
            {t(content, "card.deactivated_notice")}
          </div>
        ) : isExpiredState ? (
          <div className="my-3 space-y-2.5 rounded-xl border border-dashed border-brand-caramel/60 bg-[#4a3328] p-3 text-center text-xs text-brand-gold">
            <p>
              {isAutoNewCard
                ? t(content, "expired.notice_auto")
                : t(content, "expired.notice")}
            </p>
            {!isAutoNewCard && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGetNewCard()}
                className="min-h-[44px] w-full rounded-full bg-brand-caramel px-4 text-xs font-bold text-brand-brown transition hover:bg-brand-gold disabled:opacity-50"
              >
                {t(content, "expired.new_card_btn")}
              </button>
            )}
          </div>
        ) : (
          <div className="my-2 grid grid-cols-4 place-items-center gap-1.5">
            {Array.from({ length: required }).map((_, idx) => {
              const slot = idx + 1;
              const filled = slot <= stamps;
              const isWelcome = slot === 1 && filled && isWelcomeCycle;

              return (
                <div
                  key={slot}
                  aria-label={`${slot}`}
                  className={`flex h-[clamp(38px,6.8dvh,48px)] w-[clamp(38px,6.8dvh,48px)] items-center justify-center rounded-full border text-xs font-bold transition ${
                    isWelcome
                      ? "border-brand-gold bg-brand-gold text-brand-brown shadow"
                      : filled
                        ? "border-brand-caramel bg-brand-caramel text-brand-brown shadow"
                        : "border-dashed border-brand-gold/45 bg-transparent text-brand-gold/70"
                  }`}
                >
                  {isWelcome ? (
                    <Star className="h-4 w-4 fill-brand-brown" />
                  ) : filled ? (
                    <Check className="h-4 w-4 stroke-[3]" />
                  ) : (
                    slot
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
          {isComplete && !isDeactivated ? (
            data.pendingRedemption ? (
              <div className="w-full space-y-1.5">
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="min-w-0 font-semibold leading-tight text-brand-gold">
                    {t(content, "card.awaiting_cashier", {
                      count: data.pendingRedemption.items.length,
                    })}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCancelPending()}
                    className="shrink-0 rounded-full bg-[#4a3328] px-2.5 py-0.5 text-[11px] font-semibold text-brand-cream underline"
                  >
                    {t(content, "card.cancel_btn")}
                  </button>
                </div>
                <div className="rounded-xl bg-[#4a3328] px-2.5 py-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-brand-gold/80">
                    {t(content, "card.pending_items_label")}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {data.pendingRedemption.items.map((item) => (
                      <span
                        key={item.id}
                        className="rounded-full bg-brand-brown px-2 py-0.5 text-[10px] font-medium leading-tight text-brand-cream whitespace-normal break-words"
                      >
                        {item.itemNameSnapshot}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSheet("pick")}
                className="min-h-[44px] w-full rounded-full bg-brand-caramel py-1.5 text-xs font-bold text-brand-brown transition hover:bg-brand-gold"
              >
                {t(content, "card.choose_rewards_btn", {
                  count: data.settings.rewardPickCount,
                })}
              </button>
            )
          ) : (
            <span
              className={`truncate ${
                daysLeft !== null && daysLeft <= 7
                  ? "flex items-center gap-1 font-semibold text-amber-300"
                  : "text-[#e0cdbb]"
              }`}
            >
              {daysLeft !== null && daysLeft <= 7 && (
                <AlertTriangle className="h-3 w-3 shrink-0" />
              )}
              {expiryFormatted
                ? t(content, "card.valid_until", {
                    date: expiryFormatted,
                    days: daysLeft ?? 0,
                  })
                : t(content, "card.starts_next_visit")}
            </span>
          )}
        </div>
      </section>

      {actionMsg && !sheet && (
        <div className="rounded-xl bg-red-50 px-3 py-1.5 text-center text-xs font-medium text-red-700">
          {actionMsg}
        </div>
      )}

      {/* 3. Code Display (Code 128 default or QR per setting) */}
      <section className="shrink-0">
        {data.pendingRedemption ? (
          <MemberCodeDisplay
            value={data.pendingRedemption.redeemCode}
            codeType={codeType}
            caption={t(content, "card.redeem_caption")}
            tapZoomLabel={t(content, "card.tap_zoom")}
            closeLabel={closeLabel}
            compact
          />
        ) : (
          <MemberCodeDisplay
            value={data.customer.memberCode}
            codeType={codeType}
            caption={t(content, "card.code_caption")}
            tapZoomLabel={t(content, "card.tap_zoom")}
            closeLabel={closeLabel}
            compact
          />
        )}
      </section>

      {/* 4. Bottom Action Row (5 equal columns when all visible; Terms is never hidden) */}
      <nav
        aria-label={t(content, "card.title")}
        className={`grid w-full shrink-0 gap-1 ${navGridClass}`}
      >
        <button
          type="button"
          onClick={() => setSheet("rewards")}
          className="flex min-h-[48px] min-w-[44px] flex-col items-center justify-center rounded-xl border border-brand-line bg-brand-cream px-0.5 py-1 text-[10px] font-semibold leading-tight text-brand-brown hover:border-brand-caramel"
        >
          <Gift className="h-4 w-4 shrink-0 text-brand-caramel" />
          <span className="mt-0.5 max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-0.5">
            {t(content, "action.rewards")}
          </span>
        </button>

        {showMenuBtn && (
          <button
            type="button"
            onClick={() => setSheet("menu")}
            className="flex min-h-[48px] min-w-[44px] flex-col items-center justify-center rounded-xl border border-brand-line bg-brand-cream px-0.5 py-1 text-[10px] font-semibold leading-tight text-brand-brown hover:border-brand-caramel"
          >
            <BookOpen className="h-4 w-4 shrink-0 text-brand-caramel" />
            <span className="mt-0.5 max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-0.5">
              {t(content, "action.menu")}
            </span>
          </button>
        )}

        {showSwiggyBtn && (
          <button
            type="button"
            onClick={() => setSheet("swiggy")}
            className="flex min-h-[48px] min-w-[44px] flex-col items-center justify-center rounded-xl border border-brand-line bg-brand-cream px-0.5 py-1 text-[10px] font-semibold leading-tight text-brand-brown hover:border-brand-caramel"
          >
            <ShoppingBag className="h-4 w-4 shrink-0 text-brand-caramel" />
            <span className="mt-0.5 max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-0.5">
              {t(content, "action.swiggy")}
            </span>
          </button>
        )}

        {showReviewBtn && (
          <button
            type="button"
            onClick={() => setSheet("review")}
            className="flex min-h-[48px] min-w-[44px] flex-col items-center justify-center rounded-xl border border-brand-line bg-brand-cream px-0.5 py-1 text-[10px] font-semibold leading-tight text-brand-brown hover:border-brand-caramel"
          >
            <Star className="h-4 w-4 shrink-0 text-brand-caramel" />
            <span className="mt-0.5 max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-0.5">
              {t(content, "action.review")}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setSheet("terms")}
          className="flex min-h-[48px] min-w-[44px] flex-col items-center justify-center rounded-xl border border-brand-line bg-brand-cream px-0.5 py-1 text-[10px] font-semibold leading-tight text-brand-brown hover:border-brand-caramel"
        >
          <FileText className="h-4 w-4 shrink-0 text-brand-caramel" />
          <span className="mt-0.5 max-w-full overflow-hidden text-ellipsis whitespace-nowrap px-0.5">
            {t(content, "action.terms")}
          </span>
        </button>
      </nav>

      {/* Material T&C Re-acceptance Blocking Modal */}
      {data.requiresTermsReaccept && data.terms && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t(content, "sheet.tc_reaccept_title")}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-brand-cream p-5 text-brand-text shadow-2xl">
            <h2 className="font-serif text-xl font-bold text-brand-brown">
              {t(content, "sheet.tc_reaccept_title")}
            </h2>
            <div
              className="mt-3 space-y-2 text-xs leading-relaxed [&_li]:ml-4 [&_li]:list-disc [&_ul]:space-y-1"
              dangerouslySetInnerHTML={{ __html: data.terms.bodyHtmlSanitized }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAcceptTerms()}
              className="mt-4 min-h-[44px] w-full rounded-full bg-brand-caramel text-sm font-bold text-brand-brown"
            >
              {t(content, "sheet.tc_reaccept_btn")}
            </button>
          </div>
        </div>
      )}

      {/* Bottom Sheet: Rewards Catalog */}
      <BottomSheet
        open={sheet === "rewards"}
        onClose={() => setSheet(null)}
        closeLabel={closeLabel}
        title={t(content, "card.rewards_sheet_title", {
          count: data.rewardsCatalog.length,
          pick: data.settings.rewardPickCount,
        })}
      >
        <p className="mb-3 text-xs text-brand-muted">
          {t(content, "card.rewards_sheet_intro", {
            required,
            pick: data.settings.rewardPickCount,
          })}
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

      {/* Bottom Sheet: Menu (link, PDF, or list) */}
      <BottomSheet
        open={sheet === "menu"}
        onClose={() => setSheet(null)}
        closeLabel={closeLabel}
        title={t(content, "sheet.menu_title")}
      >
        {data.business.menuMode === "list" && data.rewardsCatalog.length > 0 ? (
          <div className="space-y-2">
            {data.rewardsCatalog.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-brand-line bg-white p-3 text-xs"
              >
                <div className="font-bold text-brand-brown">{item.name}</div>
                {item.description && (
                  <div className="text-brand-muted">{item.description}</div>
                )}
              </div>
            ))}
          </div>
        ) : data.business.menuUrl ? (
          <div className="rounded-2xl bg-brand-brown p-5 text-center text-brand-cream">
            <a
              href={data.business.menuUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-brand-caramel px-5 text-xs font-bold text-brand-brown"
            >
              {t(content, "sheet.menu_open_btn")}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        ) : (
          <p className="text-xs text-brand-muted">{t(content, "sheet.menu_empty")}</p>
        )}
      </BottomSheet>

      {/* Bottom Sheet: Swiggy */}
      <BottomSheet
        open={sheet === "swiggy"}
        onClose={() => setSheet(null)}
        closeLabel={closeLabel}
        title={t(content, "sheet.swiggy_title")}
      >
        {data.business.swiggyUrl ? (
          <div className="rounded-2xl bg-brand-brown p-5 text-center text-brand-cream">
            <a
              href={data.business.swiggyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-brand-caramel px-5 text-xs font-bold text-brand-brown"
            >
              {t(content, "sheet.swiggy_open_btn")}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        ) : (
          <p className="text-xs text-brand-muted">{t(content, "sheet.swiggy_empty")}</p>
        )}
      </BottomSheet>

      {/* Bottom Sheet: Choose 3 Rewards (sticky footer with counter + Confirm button) */}
      <BottomSheet
        open={sheet === "pick"}
        onClose={() => setSheet(null)}
        closeLabel={closeLabel}
        title={t(content, "card.pick_sheet_title", {
          pick: data.settings.rewardPickCount,
          selected: selectedIds.length,
        })}
        footer={
          <div className="space-y-2">
            {actionMsg && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
                {actionMsg}
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-brand-brown">
                {t(content, "card.pick_selected_counter", {
                  selected: selectedIds.length,
                  pick: data.settings.rewardPickCount,
                })}
              </span>
              <button
                type="button"
                disabled={busy || selectedIds.length !== data.settings.rewardPickCount}
                onClick={() => void handleConfirmPick()}
                className="min-h-[44px] flex-1 rounded-full bg-brand-caramel px-4 text-sm font-bold text-brand-brown disabled:opacity-45"
              >
                {busy
                  ? t(content, "card.generating_code")
                  : t(content, "card.confirm_selection")}
              </button>
            </div>
          </div>
        }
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
      </BottomSheet>

      {/* Bottom Sheet: Terms & Conditions */}
      <BottomSheet
        open={sheet === "terms"}
        onClose={() => setSheet(null)}
        closeLabel={closeLabel}
        title={t(content, "sheet.terms_title", {
          version: data.terms?.version ?? 1,
        })}
      >
        {data.terms ? (
          <div
            className="space-y-2 text-xs leading-relaxed text-brand-text [&_li]:ml-4 [&_li]:list-disc [&_ul]:space-y-1.5"
            dangerouslySetInnerHTML={{ __html: data.terms.bodyHtmlSanitized }}
          />
        ) : null}
        <div className="mt-4 border-t border-brand-line pt-3 text-xs">
          <Link href="/privacy" className="font-semibold text-brand-brown underline">
            {t(content, "sheet.privacy_link")}
          </Link>
        </div>
      </BottomSheet>

      {/* Bottom Sheet: Google Review */}
      <BottomSheet
        open={sheet === "review"}
        onClose={() => setSheet(null)}
        closeLabel={closeLabel}
        title={t(content, "sheet.review_title")}
      >
        <div className="rounded-2xl bg-brand-brown p-5 text-center text-brand-cream">
          <Star className="mx-auto mb-2 h-8 w-8 fill-brand-gold text-brand-gold" />
          <p className="text-xs text-[#e1d2c4]">{t(content, "sheet.review_body")}</p>
          <a
            href={data.business.googleReviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-brand-caramel px-5 text-xs font-bold text-brand-brown"
          >
            {t(content, "sheet.review_btn")}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <p className="mt-3 text-[11px] text-[#cbb9a9]">
            {t(content, "sheet.review_disclaimer")}
          </p>
        </div>
      </BottomSheet>

      {/* Bottom Sheet: Account, History, PIN & Privacy */}
      <BottomSheet
        open={sheet === "account"}
        onClose={() => setSheet(null)}
        closeLabel={closeLabel}
        title={t(content, "sheet.account_title")}
      >
        {showHistory && (
          <div className="mb-4">
            <h3 className="mb-2 text-xs font-bold uppercase text-brand-brown-light">
              {t(content, "sheet.history_heading")}
            </h3>
            {data.history.length === 0 ? (
              <p className="text-xs text-brand-muted">{t(content, "sheet.history_empty")}</p>
            ) : (
              <ul className="divide-y divide-brand-line rounded-xl border border-brand-line bg-white text-xs">
                {data.history.slice(0, 8).map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between px-3 py-2">
                    <span className="capitalize text-brand-brown">{ev.type}</span>
                    <span className="font-mono text-brand-muted">{ev.localDate}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <form onSubmit={handleChangePin} className="mb-4 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={data.settings.pinLength}
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ""))}
              placeholder={t(content, "sheet.current_pin_ph")}
              className="h-11 rounded-xl border border-brand-line bg-white px-3 text-xs"
            />
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={data.settings.pinLength}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ""))}
              placeholder={t(content, "sheet.new_pin_ph")}
              className="h-11 rounded-xl border border-brand-line bg-white px-3 text-xs"
            />
          </div>
          {actionMsg && (
            <p className="text-xs font-medium text-brand-brown">{actionMsg}</p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full rounded-full bg-brand-brown text-xs font-bold text-brand-gold"
          >
            {t(content, "sheet.change_pin_btn")}
          </button>
        </form>

        <div className="flex flex-wrap gap-2 border-t border-brand-line pt-3">
          <a
            href="/api/customer/export"
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full border border-brand-line bg-white px-3 text-xs font-semibold text-brand-brown"
          >
            <Download className="h-3.5 w-3.5" />
            {t(content, "sheet.export_data_btn")}
          </a>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full border border-brand-line bg-white px-3 text-xs font-semibold text-brand-brown"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t(content, "sheet.logout_btn")}
          </button>
          <button
            type="button"
            onClick={() => void handleDeleteAccount()}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t(content, "sheet.delete_btn")}
          </button>
        </div>
      </BottomSheet>
    </main>
  );
}
