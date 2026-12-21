"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Gift,
  LayoutDashboard,
  LogOut,
  QrCode,
  Settings,
  TicketCheck,
  Users,
} from "lucide-react";
import { roleFetch } from "@/lib/client-csrf";
import { t } from "@/lib/content/registry";

const NAV_ITEMS = [
  { href: "/admin", labelKey: "owner.nav_dashboard", icon: LayoutDashboard },
  { href: "/admin/customers", labelKey: "owner.nav_customers", icon: Users },
  { href: "/admin/rewards", labelKey: "owner.nav_rewards", icon: Gift },
  { href: "/admin/redemptions", labelKey: "owner.nav_redemptions", icon: TicketCheck },
  { href: "/admin/staff", labelKey: "owner.nav_staff", icon: QrCode },
  { href: "/admin/settings", labelKey: "owner.nav_settings", icon: Settings },
];

const IDLE_WARN_MS = 28 * 60 * 1000;
const IDLE_LOGOUT_MS = 30 * 60 * 1000;

export function AdminShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [brandName, setBrandName] = useState("Loyalty");
  const [showIdleWarning, setShowIdleWarning] = useState(false);
  const lastActivityRef = useRef<number>(Date.now());

  useEffect(() => {
    fetch("/api/admin/login", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { businessName?: string } | null) => {
        if (d?.businessName) setBrandName(d.businessName);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const bump = () => {
      lastActivityRef.current = Date.now();
      setShowIdleWarning(false);
    };
    window.addEventListener("pointerdown", bump, { passive: true });
    window.addEventListener("keydown", bump, { passive: true });

    const interval = window.setInterval(() => {
      const idle = Date.now() - lastActivityRef.current;
      if (idle >= IDLE_LOGOUT_MS) {
        void roleFetch("admin", "/api/admin/login", {
          method: "DELETE",
          body: JSON.stringify({}),
        }).finally(() => {
          router.push("/admin/login");
        });
      } else if (idle >= IDLE_WARN_MS) {
        setShowIdleWarning(true);
      }
    }, 30_000);

    return () => {
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
      window.clearInterval(interval);
    };
  }, [router]);

  async function handleLogout() {
    await roleFetch("admin", "/api/admin/login", {
      method: "DELETE",
      body: JSON.stringify({}),
    });
    router.push("/admin/login");
  }

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-brand-bg pb-20 lg:flex lg:pb-0">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-brand-line bg-brand-brown p-5 text-brand-cream lg:flex">
        <div>
          <div className="font-serif text-xl font-bold">
            {brandName}
            <span className="text-brand-caramel">.</span>
          </div>
          <div className="mt-0.5 text-[11px] uppercase tracking-widest text-brand-gold">
            {t(null, "owner.console_label")}
          </div>

          <nav aria-label={t(null, "owner.console_label")} className="mt-7 space-y-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition ${
                    active
                      ? "bg-brand-caramel font-bold text-brand-brown"
                      : "text-[#e1d2c4] hover:bg-[#4a3328]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{t(null, item.labelKey)}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-6 border-t border-[#5a4134] pt-4">
            <Link
              href="/admin/reports"
              className={`flex h-10 items-center gap-2.5 rounded-xl px-3.5 text-xs font-semibold ${
                pathname === "/admin/reports"
                  ? "bg-[#4a3328] text-brand-gold"
                  : "text-[#cbb9a9] hover:text-white"
              }`}
            >
              <BarChart3 className="h-4 w-4" />
              {t(null, "owner.nav_reports")}
            </Link>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleLogout()}
          className="flex h-11 items-center gap-2.5 rounded-xl border border-[#5a4134] px-3.5 text-xs font-semibold text-[#e1d2c4] hover:bg-[#4a3328]"
        >
          <LogOut className="h-4 w-4" />
          {t(null, "owner.sign_out")}
        </button>
      </aside>

      {/* Main Content */}
      <div className="min-w-0 flex-1">
        {showIdleWarning && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 sm:px-8">
            <span>{t(null, "owner.idle_warning")}</span>
            <button
              type="button"
              onClick={() => {
                lastActivityRef.current = Date.now();
                setShowIdleWarning(false);
              }}
              className="rounded-full bg-brand-brown px-3 py-1 text-brand-gold"
            >
              {t(null, "owner.keep_signed_in")}
            </button>
          </div>
        )}

        <header className="border-b border-brand-line bg-brand-cream px-4 py-4 sm:px-8">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="truncate font-serif text-2xl font-bold text-brand-brown">
                {title}
              </h1>
              {subtitle && <p className="text-xs text-brand-muted">{subtitle}</p>}
            </div>
            <div className="flex items-center gap-2 lg:hidden">
              <Link
                href="/admin/reports"
                className="rounded-full border border-brand-line bg-white px-3 py-1.5 text-xs font-semibold text-brand-brown"
              >
                {t(null, "owner.nav_reports_short")}
              </Link>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="rounded-full border border-brand-line bg-white px-3 py-1.5 text-xs font-semibold text-brand-muted"
              >
                {t(null, "owner.sign_out")}
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-8">{children}</main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label={t(null, "owner.console_label")}
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-6 border-t border-brand-line bg-brand-cream lg:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          const label = t(null, item.labelKey).split(" ")[0];
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-h-[52px] min-w-[44px] flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-semibold ${
                active ? "text-brand-brown" : "text-brand-muted"
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? "text-brand-caramel" : ""}`} />
              <span className="max-w-full truncate">{label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
