"use client";

import { useEffect, useState } from "react";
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

const NAV_ITEMS = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/customers", label: "Customers", icon: Users },
  { href: "/admin/rewards", label: "Rewards", icon: Gift },
  { href: "/admin/redemptions", label: "Redemptions", icon: TicketCheck },
  { href: "/admin/staff", label: "Staff & QRs", icon: QrCode },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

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

  useEffect(() => {
    fetch("/api/admin/login", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { businessName?: string } | null) => {
        if (d?.businessName) setBrandName(d.businessName);
      })
      .catch(() => {});
  }, []);

  async function handleLogout() {
    await roleFetch("admin", "/api/admin/login", {
      method: "DELETE",
      body: JSON.stringify({}),
    });
    router.push("/admin/login");
  }

  return (
    <div className="min-h-[100dvh] bg-brand-bg pb-20 lg:flex lg:pb-0">
      {/* Desktop Sidebar (max 6 primary items) */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-brand-line bg-brand-brown p-5 text-brand-cream lg:flex">
        <div>
          <div className="font-serif text-xl font-bold">
            {brandName}<span className="text-brand-caramel">.</span>
          </div>
          <div className="mt-0.5 text-[11px] uppercase tracking-widest text-brand-gold">
            Admin Console
          </div>

          <nav aria-label="Admin sidebar" className="mt-7 space-y-1.5">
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
                  <span>{item.label}</span>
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
              Reports &amp; Audit Log
            </Link>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleLogout()}
          className="flex h-11 items-center gap-2.5 rounded-xl border border-[#5a4134] px-3.5 text-xs font-semibold text-[#e1d2c4] hover:bg-[#4a3328]"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </aside>

      {/* Main Content */}
      <div className="flex-1">
        <header className="border-b border-brand-line bg-brand-cream px-4 py-4 sm:px-8">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-serif text-2xl font-bold text-brand-brown">{title}</h1>
              {subtitle && <p className="text-xs text-brand-muted">{subtitle}</p>}
            </div>
            <div className="flex items-center gap-2 lg:hidden">
              <Link
                href="/admin/reports"
                className="rounded-full border border-brand-line bg-white px-3 py-1.5 text-xs font-semibold text-brand-brown"
              >
                Reports
              </Link>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="rounded-full border border-brand-line bg-white px-3 py-1.5 text-xs font-semibold text-brand-muted"
              >
                Sign Out
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-8">{children}</main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile admin navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-6 border-t border-brand-line bg-brand-cream lg:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                active ? "text-brand-brown" : "text-brand-muted"
              }`}
            >
              <Icon
                className={`h-4 w-4 ${active ? "text-brand-caramel" : ""}`}
              />
              <span className="truncate">{item.label.split(" ")[0]}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
