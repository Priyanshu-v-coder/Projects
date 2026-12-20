"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";

interface ReportsPayload {
  visitsByDay: Array<{ localDate: string; count: number }>;
  stampsByCashier: Array<{ cashierName: string; count: number }>;
  topRewards: Array<{ itemName: string; count: number }>;
  repeatCustomerPct: number;
}

interface AuditRow {
  id: string;
  role: string;
  action: string;
  entityType: string;
  entityId: string | null;
  at: string;
}

export default function AdminReportsPage() {
  const router = useRouter();
  const [reports, setReports] = useState<ReportsPayload | null>(null);
  const [audits, setAudits] = useState<AuditRow[]>([]);

  useEffect(() => {
    async function load() {
      const [r1, r2] = await Promise.all([
        fetch("/api/admin/reports", { cache: "no-store" }),
        fetch("/api/admin/reports?audit=1", { cache: "no-store" }),
      ]);
      if (r1.status === 401 || r1.status === 403) {
        router.replace("/admin/login");
        return;
      }
      if (r1.ok) setReports((await r1.json()) as ReportsPayload);
      if (r2.ok) {
        const j = (await r2.json()) as { auditLogs: AuditRow[] };
        setAudits(j.auditLogs);
      }
    }
    void load();
  }, [router]);

  return (
    <AdminShell title="Reports & Audit Log" subtitle="Performance metrics, CSV export, and immutable audit log">
      <div className="mb-5 flex justify-end">
        <a
          href="/api/admin/reports?format=csv"
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-brand-caramel px-4 text-xs font-bold text-brand-brown"
        >
          <Download className="h-3.5 w-3.5" />
          Export Members CSV
        </a>
      </div>

      {reports && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="rounded-2xl border border-brand-line bg-brand-cream p-5 text-xs">
            <h2 className="font-serif text-base font-bold text-brand-brown">
              Repeat Customer Rate: {reports.repeatCustomerPct}%
            </h2>
            <div className="mt-3 space-y-1.5">
              {reports.visitsByDay.map((v) => (
                <div key={v.localDate} className="flex justify-between">
                  <span className="font-mono">{v.localDate}</span>
                  <strong>{v.count} stamps</strong>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-brand-line bg-brand-cream p-5 text-xs">
            <h2 className="font-serif text-base font-bold text-brand-brown">
              Stamps per Cashier
            </h2>
            <div className="mt-3 space-y-1.5">
              {reports.stampsByCashier.map((s) => (
                <div key={s.cashierName} className="flex justify-between">
                  <span>{s.cashierName}</span>
                  <strong>{s.count}</strong>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-brand-line bg-brand-cream p-5 text-xs">
            <h2 className="font-serif text-base font-bold text-brand-brown">
              Top Redeemed Items
            </h2>
            <div className="mt-3 space-y-1.5">
              {reports.topRewards.map((r) => (
                <div key={r.itemName} className="flex justify-between">
                  <span>{r.itemName}</span>
                  <strong>{r.count}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <section className="mt-6 rounded-2xl border border-brand-line bg-brand-cream p-5 text-xs">
        <h2 className="font-serif text-lg font-bold text-brand-brown">
          Immutable Audit Log (Last 100 Events)
        </h2>
        <div className="mt-3 max-h-80 overflow-y-auto divide-y divide-brand-line">
          {audits.map((a) => (
            <div key={a.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span>
                <strong className="uppercase">{a.role}</strong> ·{" "}
                <span className="font-mono">{a.action}</span> · {a.entityType}
              </span>
              <span className="font-mono text-brand-muted">
                {new Date(a.at).toLocaleString("en-IN")}
              </span>
            </div>
          ))}
        </div>
      </section>
    </AdminShell>
  );
}
