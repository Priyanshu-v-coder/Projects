"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AdminShell } from "@/components/admin/AdminShell";

interface DashboardData {
  stats: {
    members: number;
    stampsToday: number;
    rewardsGiven: number;
    activeCards: number;
  };
  setupChecklist?: Array<{
    id: string;
    label: string;
    done: boolean;
    rewardsPending: boolean;
    brandPending: boolean;
  }>;
  recentActivity: Array<{
    id: string;
    type: string;
    delta: number;
    reason: string | null;
    createdAt: string;
    customerName: string;
    memberCode: string;
  }>;
  expiringSoon: Array<{
    cycleId: string;
    stampsCount: number;
    stampsRequired: number;
    expiresAt: string;
    customerName: string;
    phoneE164: string;
  }>;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    async function load() {
      const res = await fetch("/api/admin/dashboard", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        router.replace("/admin/login");
        return;
      }
      if (res.ok) setData((await res.json()) as DashboardData);
    }
    void load();
  }, [router]);

  return (
    <AdminShell title="Dashboard" subtitle="Live overview of your loyalty program">
      {!data ? (
        <div className="text-sm text-brand-muted">Loading dashboard...</div>
      ) : (
        <div className="space-y-6">
          {/* Setup Checklist (shown until sample rewards and brand details are replaced) */}
          {data.setupChecklist?.some((item) => !item.done) && (
            <section className="rounded-3xl border border-amber-300 bg-amber-50 p-5">
              <h2 className="font-serif text-lg font-bold text-brand-brown">
                Setup Checklist
              </h2>
              <ul className="mt-2 space-y-2 text-xs text-brand-text">
                {data.setupChecklist
                  .filter((item) => !item.done)
                  .map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-white px-4 py-3"
                    >
                      <span className="font-semibold text-brand-brown">
                        {item.label}
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {item.rewardsPending && (
                          <Link
                            href="/admin/rewards"
                            className="rounded-full bg-brand-caramel px-3 py-1 font-semibold text-brand-brown hover:bg-brand-gold"
                          >
                            Edit Rewards
                          </Link>
                        )}
                        {item.brandPending && (
                          <Link
                            href="/admin/settings"
                            className="rounded-full bg-brand-sand px-3 py-1 font-semibold text-brand-brown hover:bg-brand-gold"
                          >
                            Edit Brand Details
                          </Link>
                        )}
                      </div>
                    </li>
                  ))}
              </ul>
            </section>
          )}

          {/* 4 Stat Tiles */}
          <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { label: "Total Members", value: data.stats.members },
              { label: "Stamps Today", value: data.stats.stampsToday },
              { label: "Rewards Given", value: data.stats.rewardsGiven },
              { label: "Active Cards", value: data.stats.activeCards },
            ].map((tile) => (
              <div
                key={tile.label}
                className="rounded-2xl border border-brand-line bg-brand-cream p-5 shadow-sm"
              >
                <div className="text-xs text-brand-muted">{tile.label}</div>
                <div className="mt-2 font-serif text-3xl font-bold text-brand-brown">
                  {tile.value}
                </div>
              </div>
            ))}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-brand-line bg-brand-cream p-5">
              <h2 className="font-serif text-lg font-bold text-brand-brown">
                Recent Activity
              </h2>
              <div className="mt-3 divide-y divide-brand-line text-xs">
                {data.recentActivity.map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-bold text-brand-brown">
                        {a.customerName}{" "}
                        <span className="font-mono font-normal text-brand-muted">
                          ({a.memberCode})
                        </span>
                      </div>
                      <div className="text-brand-muted">
                        {a.type} · {new Date(a.createdAt).toLocaleString("en-IN")}
                      </div>
                    </div>
                    <span
                      className={`font-bold ${
                        a.delta > 0 ? "text-brand-green" : "text-amber-700"
                      }`}
                    >
                      {a.delta > 0 ? `+${a.delta}` : a.delta}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-3xl border border-brand-line bg-brand-cream p-5">
              <h2 className="font-serif text-lg font-bold text-brand-brown">
                Cards Expiring in 7 Days
              </h2>
              {data.expiringSoon.length === 0 ? (
                <p className="mt-3 text-xs text-brand-muted">
                  No cards expiring within the next 7 days.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-brand-line text-xs">
                  {data.expiringSoon.map((ex) => (
                    <div
                      key={ex.cycleId}
                      className="flex items-center justify-between py-2.5"
                    >
                      <div>
                        <div className="font-bold text-brand-brown">
                          {ex.customerName}
                        </div>
                        <div className="font-mono text-brand-muted">{ex.phoneE164}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-amber-700">
                          {ex.stampsCount}/{ex.stampsRequired}
                        </div>
                        <div className="text-[11px] text-brand-muted">
                          Exp {new Date(ex.expiresAt).toLocaleDateString("en-IN")}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
