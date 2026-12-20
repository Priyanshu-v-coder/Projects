"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminShell } from "@/components/admin/AdminShell";
import { roleFetch } from "@/lib/client-csrf";

interface RedemptionRow {
  id: string;
  status: string;
  redeemCode: string;
  createdAt: string;
  fulfilledAt: string | null;
  customerName: string;
  phoneE164: string;
  items: Array<{ id: string; itemNameSnapshot: string }>;
}

export default function AdminRedemptionsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<RedemptionRow[]>([]);
  const [status, setStatus] = useState("all");

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/redemptions?status=${status}`, {
      cache: "no-store",
    });
    if (res.status === 401 || res.status === 403) {
      router.replace("/admin/login");
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as { redemptions: RedemptionRow[] };
      setRows(json.redemptions);
    }
  }, [router, status]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(payload: Record<string, unknown>) {
    await roleFetch("admin", "/api/admin/redemptions", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    await load();
  }

  return (
    <AdminShell title="Redemptions" subtitle="Review pending, fulfilled, and cancelled rewards">
      <div className="mb-4 flex flex-wrap gap-2">
        {["all", "pending", "fulfilled", "cancelled", "expired"].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(s)}
            className={`h-9 rounded-full px-4 text-xs font-bold capitalize ${
              status === s
                ? "bg-brand-brown text-brand-gold"
                : "border border-brand-line bg-brand-cream text-brand-brown"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {rows.map((r) => (
          <div
            key={r.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-line bg-brand-cream p-4 text-xs"
          >
            <div>
              <div className="font-bold text-brand-brown">
                {r.customerName} ({r.phoneE164}) ·{" "}
                <span className="font-mono text-brand-caramel">{r.redeemCode}</span>
              </div>
              <div className="mt-1 text-brand-muted">
                Items: {r.items.map((i) => i.itemNameSnapshot).join(", ")}
              </div>
              <div className="mt-0.5 text-[11px] text-brand-muted">
                Created {new Date(r.createdAt).toLocaleString("en-IN")} · Status:{" "}
                <strong className="uppercase">{r.status}</strong>
              </div>
            </div>

            {r.status === "pending" && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void act({ action: "fulfill", redeemCode: r.redeemCode })
                  }
                  className="h-9 rounded-full bg-emerald-600 px-4 font-bold text-white"
                >
                  Give
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void act({ action: "cancel", redemptionId: r.id })
                  }
                  className="h-9 rounded-full border border-red-200 bg-red-50 px-4 font-bold text-red-700"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </AdminShell>
  );
}
