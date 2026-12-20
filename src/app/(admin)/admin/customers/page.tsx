"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, Upload } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { roleFetch } from "@/lib/client-csrf";

interface CustomerRow {
  id: string;
  name: string;
  phoneE164: string;
  memberCode: string;
  status: string;
  lifetimeStamps: number;
  cycleStatus: string | null;
  stampsCount: number | null;
  stampsRequired: number | null;
}

export default function AdminCustomersPage() {
  const router = useRouter();
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [msg, setMsg] = useState<string | null>(null);

  // Add customer state
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPin, setNewPin] = useState("");

  // Merge state
  const [mergeSource, setMergeSource] = useState("");
  const [mergeTarget, setMergeTarget] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(
      `/api/admin/customers?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`,
      { cache: "no-store" }
    );
    if (res.status === 401 || res.status === 403) {
      router.replace("/admin/login");
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as { customers: CustomerRow[] };
      setRows(json.customers);
    }
  }, [filter, q, router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function postAction(payload: Record<string, unknown>, okText: string) {
    setMsg(null);
    const res = await roleFetch("admin", "/api/admin/customers", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMsg(json.error ?? "Action failed");
      return false;
    }
    setMsg(okText);
    await load();
    return true;
  }

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed = lines
      .slice(lines[0]?.toLowerCase().includes("phone") ? 1 : 0)
      .map((line) => {
        const [name, phone] = line.split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
        return { name: name || "", phone: phone || "" };
      })
      .filter((r) => r.name && r.phone);

    const res = await roleFetch("admin", "/api/admin/customers", {
      method: "POST",
      body: JSON.stringify({ action: "import_csv", rows: parsed }),
    });
    const json = (await res.json()) as { imported?: number; skipped?: number; error?: string };
    setMsg(
      res.ok
        ? `CSV imported ${json.imported} members (${json.skipped} skipped).`
        : json.error ?? "Import failed"
    );
    await load();
  }

  return (
    <AdminShell title="Customers" subtitle="Search, adjust stamps, reset PINs, merge or import">
      <div className="space-y-5">
        {/* Search & Filters */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-brand-line bg-brand-cream p-4">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-brand-muted" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, phone, or member code..."
              className="h-10 w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-xs"
            />
          </div>
          {["all", "active", "near", "expired", "blocked"].map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`h-10 rounded-full px-3.5 text-xs font-bold capitalize ${
                filter === f
                  ? "bg-brand-brown text-brand-gold"
                  : "border border-brand-line bg-white text-brand-brown"
              }`}
            >
              {f === "near" ? "Near Reward" : f}
            </button>
          ))}
          <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-brand-line bg-white px-3.5 text-xs font-semibold text-brand-brown">
            <Upload className="h-3.5 w-3.5" />
            Import CSV
            <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
          </label>
        </div>

        {msg && (
          <div className="rounded-xl border border-brand-line bg-brand-sand px-4 py-2.5 text-xs font-semibold text-brand-brown">
            {msg}
          </div>
        )}

        {/* Quick Add + Merge */}
        <div className="grid gap-4 lg:grid-cols-2">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await postAction(
                { action: "create", name: newName, phone: newPhone, pin: newPin },
                "Customer added."
              );
              if (ok) {
                setNewName("");
                setNewPhone("");
                setNewPin("");
              }
            }}
            className="flex flex-wrap items-center gap-2 rounded-2xl border border-brand-line bg-brand-cream p-4 text-xs"
          >
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Name"
              className="h-10 flex-1 rounded-xl border border-brand-line bg-white px-3"
            />
            <input
              type="text"
              required
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Phone"
              className="h-10 w-32 rounded-xl border border-brand-line bg-white px-3"
            />
            <input
              type="text"
              required
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder="PIN (6 digits)"
              className="h-10 w-28 rounded-xl border border-brand-line bg-white px-3"
            />
            <button
              type="submit"
              className="inline-flex h-10 items-center gap-1 rounded-full bg-brand-caramel px-4 font-bold text-brand-brown"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </form>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await postAction(
                { action: "merge", sourceId: mergeSource, targetId: mergeTarget },
                "Duplicate customers merged."
              );
            }}
            className="flex flex-wrap items-center gap-2 rounded-2xl border border-brand-line bg-brand-cream p-4 text-xs"
          >
            <select
              value={mergeSource}
              onChange={(e) => setMergeSource(e.target.value)}
              className="h-10 flex-1 rounded-xl border border-brand-line bg-white px-2"
            >
              <option value="">Duplicate (merge from)...</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.phoneE164})
                </option>
              ))}
            </select>
            <select
              value={mergeTarget}
              onChange={(e) => setMergeTarget(e.target.value)}
              className="h-10 flex-1 rounded-xl border border-brand-line bg-white px-2"
            >
              <option value="">Keep (merge into)...</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.phoneE164})
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="h-10 rounded-full bg-brand-brown px-4 font-bold text-brand-gold"
            >
              Merge
            </button>
          </form>
        </div>

        {/* Customer Table */}
        <div className="overflow-x-auto rounded-2xl border border-brand-line bg-brand-cream">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-brand-line bg-brand-sand text-brand-brown">
              <tr>
                <th className="p-3">Member</th>
                <th className="p-3">Phone &amp; Code</th>
                <th className="p-3">Cycle</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-line">
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="p-3 font-bold text-brand-brown">{c.name}</td>
                  <td className="p-3 font-mono">
                    <div>{c.phoneE164}</div>
                    <div className="text-[11px] text-brand-muted">{c.memberCode}</div>
                  </td>
                  <td className="p-3 font-semibold">
                    {c.stampsCount ?? 0} / {c.stampsRequired ?? 12}
                    <div className="text-[11px] text-brand-muted">
                      Lifetime: {c.lifetimeStamps}
                    </div>
                  </td>
                  <td className="p-3 capitalize">{c.status}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const deltaStr = prompt("Stamp adjustment (+1, -1, etc.):", "1");
                          const reason = prompt("Mandatory reason:");
                          if (!deltaStr || !reason) return;
                          await postAction(
                            {
                              action: "adjust_stamps",
                              customerId: c.id,
                              delta: Number(deltaStr),
                              reason,
                            },
                            "Stamps adjusted."
                          );
                        }}
                        className="rounded-lg border border-brand-line bg-white px-2.5 py-1 font-semibold"
                      >
                        Adjust ±
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const newPin = prompt("Enter new 6-digit PIN:");
                          if (!newPin) return;
                          await postAction(
                            { action: "reset_pin", customerId: c.id, newPin },
                            "PIN reset."
                          );
                        }}
                        className="rounded-lg border border-brand-line bg-white px-2.5 py-1 font-semibold"
                      >
                        Reset PIN
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void postAction(
                            {
                              action: "toggle_block",
                              customerId: c.id,
                              block: c.status !== "blocked",
                            },
                            c.status === "blocked" ? "Unblocked." : "Blocked."
                          )
                        }
                        className="rounded-lg border border-brand-line bg-white px-2.5 py-1 font-semibold"
                      >
                        {c.status === "blocked" ? "Unblock" : "Block"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Delete & anonymize ${c.name}?`)) {
                            void postAction(
                              { action: "delete", customerId: c.id },
                              "Customer deleted."
                            );
                          }
                        }}
                        className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 font-semibold text-red-700"
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AdminShell>
  );
}
