"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Plus } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { roleFetch } from "@/lib/client-csrf";

interface CashierRow {
  id: string;
  name: string;
  username: string;
  isActive: boolean;
}

interface TableRow {
  id: string;
  label: string;
  token: string;
  isActive: boolean;
}

export default function AdminStaffAndTablesPage() {
  const router = useRouter();
  const [cashiers, setCashiers] = useState<CashierRow[]>([]);
  const [tables, setTables] = useState<TableRow[]>([]);
  const [cName, setCName] = useState("");
  const [cUser, setCUser] = useState("");
  const [cPass, setCPass] = useState("");
  const [tLabel, setTLabel] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/staff", { cache: "no-store" });
    if (res.status === 401 || res.status === 403) {
      router.replace("/admin/login");
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as {
        cashiers: CashierRow[];
        tables: TableRow[];
      };
      setCashiers(json.cashiers);
      setTables(json.tables);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(payload: Record<string, unknown>, okText: string) {
    setMsg(null);
    const res = await roleFetch("admin", "/api/admin/staff", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMsg(json.error ?? "Request failed");
      return false;
    }
    setMsg(okText);
    await load();
    return true;
  }

  return (
    <AdminShell title="Staff & Table QRs" subtitle="Manage counter cashiers and printable table QR PDFs">
      {msg && (
        <div className="mb-4 rounded-xl border border-brand-line bg-brand-sand px-4 py-2 text-xs font-semibold text-brand-brown">
          {msg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Cashiers */}
        <section className="rounded-3xl border border-brand-line bg-brand-cream p-5">
          <h2 className="font-serif text-lg font-bold text-brand-brown">Cashiers</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await act(
                { action: "create_cashier", name: cName, username: cUser, password: cPass },
                "Cashier created."
              );
              if (ok) {
                setCName("");
                setCUser("");
                setCPass("");
              }
            }}
            className="mt-3 grid grid-cols-2 gap-2 text-xs"
          >
            <input
              type="text"
              required
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              placeholder="Staff name"
              className="h-10 rounded-xl border border-brand-line bg-white px-3"
            />
            <input
              type="text"
              required
              value={cUser}
              onChange={(e) => setCUser(e.target.value)}
              placeholder="username"
              className="h-10 rounded-xl border border-brand-line bg-white px-3"
            />
            <input
              type="password"
              required
              minLength={10}
              value={cPass}
              onChange={(e) => setCPass(e.target.value)}
              placeholder="Password (10+ chars)"
              className="h-10 rounded-xl border border-brand-line bg-white px-3"
            />
            <button
              type="submit"
              className="inline-flex h-10 items-center justify-center gap-1 rounded-full bg-brand-caramel font-bold text-brand-brown"
            >
              <Plus className="h-3.5 w-3.5" /> Add Cashier
            </button>
          </form>

          <div className="mt-4 space-y-2 text-xs">
            {cashiers.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-xl border border-brand-line bg-white p-3"
              >
                <div>
                  <div className="font-bold text-brand-brown">{c.name}</div>
                  <div className="font-mono text-brand-muted">@{c.username}</div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const pw = prompt("New password (10+ chars):");
                      if (pw) {
                        await act(
                          { action: "reset_cashier_password", id: c.id, newPassword: pw },
                          "Cashier password reset."
                        );
                      }
                    }}
                    className="rounded-full border border-brand-line px-3 py-1 font-semibold"
                  >
                    Reset PW
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void act(
                        { action: "toggle_cashier", id: c.id, isActive: !c.isActive },
                        "Cashier status updated."
                      )
                    }
                    className={`rounded-full px-3 py-1 font-bold ${
                      c.isActive
                        ? "bg-emerald-50 text-brand-green"
                        : "bg-red-50 text-red-700"
                    }`}
                  >
                    {c.isActive ? "Active" : "Disabled"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Tables & Printable PDF */}
        <section className="rounded-3xl border border-brand-line bg-brand-cream p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif text-lg font-bold text-brand-brown">
              Tables &amp; QR Codes
            </h2>
            <a
              href="/api/admin/tables/pdf"
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-brand-brown px-4 text-xs font-bold text-brand-gold"
            >
              <Download className="h-3.5 w-3.5" />
              Download Table QR PDF
            </a>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await act(
                { action: "create_table", label: tLabel },
                "Table created."
              );
              if (ok) setTLabel("");
            }}
            className="mt-3 flex gap-2 text-xs"
          >
            <input
              type="text"
              required
              value={tLabel}
              onChange={(e) => setTLabel(e.target.value)}
              placeholder="Table label (e.g. Patio 04)"
              className="h-10 flex-1 rounded-xl border border-brand-line bg-white px-3"
            />
            <button
              type="submit"
              className="inline-flex h-10 items-center gap-1 rounded-full bg-brand-caramel px-4 font-bold text-brand-brown"
            >
              <Plus className="h-3.5 w-3.5" /> Add Table
            </button>
          </form>

          <div className="mt-4 space-y-2 text-xs">
            {tables.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between rounded-xl border border-brand-line bg-white p-3"
              >
                <div>
                  <div className="font-bold text-brand-brown">{t.label}</div>
                  <div className="font-mono text-[11px] text-brand-muted">
                    /t/{t.token.slice(0, 12)}…
                  </div>
                </div>
                {t.isActive ? (
                  <button
                    type="button"
                    onClick={() =>
                      void act({ action: "revoke_table", id: t.id }, "Table token revoked.")
                    }
                    className="rounded-full border border-red-200 bg-red-50 px-3 py-1 font-semibold text-red-700"
                  >
                    Revoke
                  </button>
                ) : (
                  <span className="text-brand-muted">Revoked</span>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </AdminShell>
  );
}
