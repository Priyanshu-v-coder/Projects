"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { BarcodeScanner } from "@/components/cashier/BarcodeScanner";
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
  expiresAt: string | null;
}

interface PaginationInfo {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

interface CustomerProfile {
  customer: {
    id: string;
    name: string;
    phoneE164: string;
    memberCode: string;
    status: string;
    lifetimeStamps: number;
    tcVersionAccepted: number;
    notes: string | null;
    createdAt: string;
  };
  cycles: Array<{
    id: string;
    status: string;
    stampsCount: number;
    stampsRequired: number;
    startedAt: string | null;
    expiresAt: string | null;
  }>;
  history: Array<{
    id: string;
    type: string;
    delta: number;
    previousBalance: number | null;
    newBalance: number | null;
    billAmountPaise: number | null;
    actorType: string;
    reason: string | null;
    rejected: boolean;
    rejectReason: string | null;
    voided: boolean;
    createdAt: string;
  }>;
  redemptions: Array<{
    id: string;
    redeemCode: string;
    status: string;
    createdAt: string;
    items: Array<{ id: string; itemNameSnapshot: string }>;
  }>;
}

export default function AdminCustomersPage() {
  const router = useRouter();
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [pagination, setPagination] = useState<PaginationInfo>({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
  });
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [showScanner, setShowScanner] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Add customer state
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPin, setNewPin] = useState("");

  // Merge state
  const [mergeSource, setMergeSource] = useState("");
  const [mergeTarget, setMergeTarget] = useState("");

  // Profile modal state
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [adjustMode, setAdjustMode] = useState<"add" | "remove" | "set">("add");
  const [adjustVal, setAdjustVal] = useState("1");
  const [adjustReason, setAdjustReason] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [resetPinVal, setResetPinVal] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(
      `/api/admin/customers?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(
        filter
      )}&page=${page}&pageSize=20`,
      { cache: "no-store" }
    );
    if (res.status === 401 || res.status === 403) {
      router.replace("/admin/login");
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as {
        customers: CustomerRow[];
        pagination?: PaginationInfo;
      };
      setRows(json.customers);
      if (json.pagination) setPagination(json.pagination);
    }
  }, [filter, page, q, router]);

  useEffect(() => {
    void load();
  }, [load]);

  const openProfile = useCallback(async (id: string) => {
    const res = await fetch(`/api/admin/customers?id=${encodeURIComponent(id)}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const json = (await res.json()) as CustomerProfile;
      setProfile(json);
      setNotesDraft(json.customer.notes ?? "");
      setAdjustReason("");
      setAdjustVal("1");
      setAdjustMode("add");
      setResetPinVal("");
    }
  }, []);

  async function postAction(
    payload: Record<string, unknown>,
    okText: string,
    reloadProfileId?: string
  ) {
    setMsg(null);
    const res = await roleFetch("admin", "/api/admin/customers", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { error?: string; export?: unknown };
    if (!res.ok) {
      setMsg(json.error ?? "Action failed");
      return { ok: false, json };
    }
    setMsg(okText);
    await load();
    if (reloadProfileId) await openProfile(reloadProfileId);
    return { ok: true, json };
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
    const json = (await res.json()) as {
      imported?: number;
      skipped?: number;
      error?: string;
    };
    setMsg(
      res.ok
        ? `CSV imported ${json.imported} members (${json.skipped} skipped).`
        : json.error ?? "Import failed"
    );
    await load();
  }

  const activeCycle = profile?.cycles.find(
    (c) => c.status === "active" || c.status === "complete"
  );
  const currentBalance = activeCycle?.stampsCount ?? 0;
  const maxStamps = activeCycle?.stampsRequired ?? 12;
  const parsedVal = Math.max(0, Math.floor(Number(adjustVal) || 0));
  const previewNewBalance =
    adjustMode === "add"
      ? Math.min(maxStamps, currentBalance + parsedVal)
      : adjustMode === "remove"
        ? Math.max(0, currentBalance - parsedVal)
        : Math.min(maxStamps, Math.max(0, parsedVal));

  async function handleApplyAdjustment() {
    if (!profile || adjustReason.trim().length < 3) return;
    if (adjustMode === "set") {
      await postAction(
        {
          action: "set_balance",
          customerId: profile.customer.id,
          targetBalance: previewNewBalance,
          reason: adjustReason.trim(),
        },
        `Balance updated (${currentBalance} → ${previewNewBalance}).`,
        profile.customer.id
      );
    } else {
      const delta =
        adjustMode === "add" ? parsedVal : -Math.min(currentBalance, parsedVal);
      if (delta === 0) return;
      await postAction(
        {
          action: "adjust_stamps",
          customerId: profile.customer.id,
          delta,
          reason: adjustReason.trim(),
        },
        `Balance adjusted (${currentBalance} → ${previewNewBalance}).`,
        profile.customer.id
      );
    }
    setAdjustReason("");
  }

  async function handleExportCustomer(id: string, memberCode: string) {
    const { ok, json } = await postAction(
      { action: "export_customer", customerId: id },
      "Customer data exported."
    );
    if (ok && json.export) {
      const blob = new Blob([JSON.stringify(json.export, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `customer-${memberCode}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  }

  return (
    <AdminShell
      title="Customers"
      subtitle="Search, scan, view profiles, manage stamps, merge or import"
    >
      <div className="space-y-4">
        {/* Search, Scan & Filters */}
        <div className="space-y-2 rounded-2xl border border-brand-line bg-brand-cream p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-brand-muted" />
              <input
                type="text"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
                placeholder="Search name, phone, or member code..."
                className="min-h-[44px] w-full rounded-xl border border-brand-line bg-white pl-9 pr-3 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowScanner((s) => !s)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-brand-brown px-4 text-xs font-bold text-brand-gold"
            >
              <Camera className="h-4 w-4" />
              Scan Code
            </button>
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-brand-line bg-white px-3.5 text-xs font-semibold text-brand-brown">
              <Upload className="h-3.5 w-3.5" />
              Import CSV
              <input
                type="file"
                accept=".csv"
                onChange={handleCsvUpload}
                className="hidden"
              />
            </label>
          </div>

          {showScanner && (
            <div className="max-w-sm pt-2">
              <BarcodeScanner
                onDetected={(code) => {
                  setQ(code);
                  setPage(1);
                  setShowScanner(false);
                }}
              />
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 pt-1">
            {[
              { id: "all", label: "All" },
              { id: "active", label: "Active" },
              { id: "near", label: "Near Reward" },
              { id: "expired", label: "Expired" },
              { id: "archived", label: "Archived" },
              { id: "deactivated", label: "Deactivated" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFilter(f.id);
                  setPage(1);
                }}
                className={`min-h-[36px] rounded-full px-3 text-xs font-bold ${
                  filter === f.id
                    ? "bg-brand-brown text-brand-gold"
                    : "border border-brand-line bg-white text-brand-brown"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {msg && (
          <div className="rounded-xl border border-brand-line bg-brand-sand px-4 py-2.5 text-xs font-semibold text-brand-brown">
            {msg}
          </div>
        )}

        {/* Quick Add + Merge */}
        <div className="grid gap-3 lg:grid-cols-2">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const { ok } = await postAction(
                { action: "create", name: newName, phone: newPhone, pin: newPin },
                "Customer added."
              );
              if (ok) {
                setNewName("");
                setNewPhone("");
                setNewPin("");
              }
            }}
            className="flex flex-wrap items-center gap-2 rounded-2xl border border-brand-line bg-brand-cream p-3.5 text-xs"
          >
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full name"
              className="min-h-[44px] min-w-[120px] flex-1 rounded-xl border border-brand-line bg-white px-3"
            />
            <input
              type="text"
              required
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Mobile"
              className="min-h-[44px] w-28 rounded-xl border border-brand-line bg-white px-3"
            />
            <input
              type="text"
              required
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              placeholder="PIN"
              className="min-h-[44px] w-24 rounded-xl border border-brand-line bg-white px-3"
            />
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-brand-caramel px-4 font-bold text-brand-brown"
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
            className="flex flex-wrap items-center gap-2 rounded-2xl border border-brand-line bg-brand-cream p-3.5 text-xs"
          >
            <select
              value={mergeSource}
              onChange={(e) => setMergeSource(e.target.value)}
              className="min-h-[44px] min-w-[120px] flex-1 rounded-xl border border-brand-line bg-white px-2"
            >
              <option value="">Duplicate (from)...</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.phoneE164})
                </option>
              ))}
            </select>
            <select
              value={mergeTarget}
              onChange={(e) => setMergeTarget(e.target.value)}
              className="min-h-[44px] min-w-[120px] flex-1 rounded-xl border border-brand-line bg-white px-2"
            >
              <option value="">Keep (into)...</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.phoneE164})
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="min-h-[44px] rounded-full bg-brand-brown px-4 font-bold text-brand-gold"
            >
              Merge
            </button>
          </form>
        </div>

        {/* Customer Table */}
        <div className="overflow-x-auto rounded-2xl border border-brand-line bg-brand-cream">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="border-b border-brand-line bg-brand-sand text-brand-brown">
              <tr>
                <th className="p-3">Member</th>
                <th className="p-3">Mobile &amp; Code</th>
                <th className="p-3">Card</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-line">
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="p-3 font-bold text-brand-brown">{c.name}</td>
                  <td className="p-3 font-mono text-[11px] text-brand-muted">
                    <div>{c.phoneE164}</div>
                    <div>{c.memberCode}</div>
                  </td>
                  <td className="p-3 font-mono font-bold text-brand-brown">
                    {c.stampsCount ?? 0} / {c.stampsRequired ?? 12}
                  </td>
                  <td className="p-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        c.status === "blocked"
                          ? "bg-red-100 text-red-700"
                          : c.cycleStatus
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {c.status === "blocked"
                        ? "deactivated"
                        : c.cycleStatus ?? "expired"}
                    </span>
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openProfile(c.id)}
                        className="rounded-full bg-brand-caramel px-3 py-1.5 font-bold text-brand-brown"
                      >
                        Profile &amp; Stamps
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void postAction(
                            {
                              action: "toggle_block",
                              customerId: c.id,
                              block: c.status === "active",
                            },
                            c.status === "active"
                              ? "Customer deactivated."
                              : "Customer reactivated."
                          )
                        }
                        className="rounded-full border border-brand-line bg-white px-3 py-1.5 font-semibold text-brand-brown"
                      >
                        {c.status === "active" ? "Deactivate" : "Reactivate"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-brand-muted">
                    No customers match your search or filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between text-xs text-brand-muted">
          <span>
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-brand-line bg-white px-3 font-semibold text-brand-brown disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-brand-line bg-white px-3 font-semibold text-brand-brown disabled:opacity-40"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Customer Profile & Stamp Management Modal */}
      {profile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Customer profile ${profile.customer.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3"
          onClick={() => setProfile(null)}
        >
          <div
            className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-brand-cream shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-brand-line p-4">
              <div className="min-w-0">
                <h2 className="truncate font-serif text-xl font-bold text-brand-brown">
                  {profile.customer.name}
                </h2>
                <p className="font-mono text-xs text-brand-muted">
                  {profile.customer.phoneE164} · {profile.customer.memberCode} ·{" "}
                  {currentBalance}/{maxStamps}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close profile"
                onClick={() => setProfile(null)}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-sand text-brand-brown"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs">
              {/* Stamp Management (OWN-29..37) */}
              <section className="rounded-2xl border border-brand-line bg-white p-3.5">
                <h3 className="font-serif text-sm font-bold text-brand-brown">
                  Manage Stamps (Manual)
                </h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "add", label: "Add" },
                      { id: "remove", label: "Remove" },
                      { id: "set", label: "Set Balance" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAdjustMode(m.id)}
                      className={`min-h-[36px] rounded-full px-3 font-bold ${
                        adjustMode === m.id
                          ? "bg-brand-brown text-brand-gold"
                          : "border border-brand-line bg-brand-bg text-brand-brown"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  <input
                    type="number"
                    min="0"
                    max={maxStamps}
                    value={adjustVal}
                    onChange={(e) => setAdjustVal(e.target.value)}
                    placeholder="Amount"
                    className="min-h-[44px] rounded-xl border border-brand-line px-3"
                  />
                  <input
                    type="text"
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                    placeholder="Mandatory reason (min 3 chars)"
                    className="min-h-[44px] rounded-xl border border-brand-line px-3"
                  />
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-sand px-3 py-2 font-semibold text-brand-brown">
                  <span>
                    Preview: {currentBalance} → {previewNewBalance} / {maxStamps}
                  </span>
                  <button
                    type="button"
                    disabled={adjustReason.trim().length < 3}
                    onClick={() => void handleApplyAdjustment()}
                    className="min-h-[36px] rounded-full bg-brand-caramel px-4 font-bold text-brand-brown disabled:opacity-40"
                  >
                    Confirm Adjustment
                  </button>
                </div>
              </section>

              {/* Expired Card / Reset PIN / Notes / Export / Anonymize */}
              <section className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-2 rounded-2xl border border-brand-line bg-white p-3">
                  <div className="font-bold text-brand-brown">Reset Customer PIN</div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={resetPinVal}
                      onChange={(e) =>
                        setResetPinVal(e.target.value.replace(/\D/g, ""))
                      }
                      placeholder="New 4-6 digit PIN"
                      className="min-h-[40px] flex-1 rounded-xl border border-brand-line px-3"
                    />
                    <button
                      type="button"
                      disabled={resetPinVal.length < 4}
                      onClick={async () => {
                        await postAction(
                          {
                            action: "reset_pin",
                            customerId: profile.customer.id,
                            newPin: resetPinVal,
                          },
                          "Customer PIN reset.",
                          profile.customer.id
                        );
                        setResetPinVal("");
                      }}
                      className="rounded-full bg-brand-brown px-3 font-bold text-brand-gold disabled:opacity-40"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                <div className="space-y-2 rounded-2xl border border-brand-line bg-white p-3">
                  <div className="font-bold text-brand-brown">Card &amp; Data Actions</div>
                  <div className="flex flex-wrap gap-1.5">
                    {!activeCycle && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void postAction(
                              {
                                action: "archive_expired",
                                customerId: profile.customer.id,
                              },
                              "Expired card archived.",
                              profile.customer.id
                            )
                          }
                          className="rounded-full border border-brand-line px-2.5 py-1 font-semibold"
                        >
                          Archive Expired
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void postAction(
                              {
                                action: "issue_new_card",
                                customerId: profile.customer.id,
                              },
                              "New card issued.",
                              profile.customer.id
                            )
                          }
                          className="rounded-full bg-brand-caramel px-2.5 py-1 font-bold text-brand-brown"
                        >
                          Issue New Card
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void handleExportCustomer(
                          profile.customer.id,
                          profile.customer.memberCode
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-brand-line px-2.5 py-1 font-semibold"
                    >
                      <Download className="h-3 w-3" /> Export
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (
                          !window.confirm(
                            "Anonymize this customer? Personal details will be permanently removed."
                          )
                        )
                          return;
                        await postAction(
                          { action: "anonymize", customerId: profile.customer.id },
                          "Customer anonymized."
                        );
                        setProfile(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 font-semibold text-red-700"
                    >
                      <Trash2 className="h-3 w-3" /> Anonymize
                    </button>
                  </div>
                </div>
              </section>

              {/* Notes */}
              <section className="rounded-2xl border border-brand-line bg-white p-3">
                <div className="mb-1.5 font-bold text-brand-brown">Owner Notes</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Private notes about this customer..."
                    className="min-h-[40px] flex-1 rounded-xl border border-brand-line px-3"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void postAction(
                        {
                          action: "update_notes",
                          customerId: profile.customer.id,
                          notes: notesDraft,
                        },
                        "Notes saved.",
                        profile.customer.id
                      )
                    }
                    className="rounded-full bg-brand-brown px-4 font-bold text-brand-gold"
                  >
                    Save
                  </button>
                </div>
              </section>

              {/* Stamp Ledger */}
              <section className="rounded-2xl border border-brand-line bg-white p-3">
                <div className="mb-2 font-bold text-brand-brown">
                  Stamp &amp; Adjustment History
                </div>
                <div className="divide-y divide-brand-line">
                  {profile.history.map((h) => (
                    <div
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <div>
                        <span className="font-bold capitalize text-brand-brown">
                          {h.type}
                        </span>{" "}
                        <span className="text-brand-muted">
                          · {h.actorType === "admin" ? "Manual (Owner)" : h.actorType}
                          {h.billAmountPaise != null
                            ? ` · ₹${(h.billAmountPaise / 100).toFixed(2)}`
                            : ""}
                          {h.previousBalance != null && h.newBalance != null
                            ? ` · ${h.previousBalance} → ${h.newBalance}`
                            : ""}
                          {h.rejected ? " · REJECTED" : ""}
                          {h.voided ? " · VOIDED" : ""}
                        </span>
                        {h.reason && (
                          <div className="text-[11px] text-brand-muted">
                            Reason: {h.reason}
                          </div>
                        )}
                      </div>
                      {!h.rejected && !h.voided && h.type === "earn" && (
                        <button
                          type="button"
                          onClick={async () => {
                            const r = prompt("Reason for voiding this stamp:");
                            if (!r || r.trim().length < 3) return;
                            await postAction(
                              {
                                action: "void_stamp",
                                stampEventId: h.id,
                                reason: r.trim(),
                              },
                              "Stamp voided.",
                              profile.customer.id
                            );
                          }}
                          className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700"
                        >
                          Void
                        </button>
                      )}
                    </div>
                  ))}
                  {profile.history.length === 0 && (
                    <div className="py-2 text-brand-muted">No stamp events yet.</div>
                  )}
                </div>
              </section>

              {/* Redemptions */}
              {profile.redemptions.length > 0 && (
                <section className="rounded-2xl border border-brand-line bg-white p-3">
                  <div className="mb-2 font-bold text-brand-brown">
                    Redemption History
                  </div>
                  <div className="space-y-1.5">
                    {profile.redemptions.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-bg px-3 py-2"
                      >
                        <div>
                          <span className="font-mono font-bold text-brand-brown">
                            {r.redeemCode}
                          </span>{" "}
                          <span className="text-brand-muted">
                            · {r.items.map((i) => i.itemNameSnapshot).join(", ")}
                          </span>
                        </div>
                        <span className="uppercase text-[10px] font-bold text-brand-brown-light">
                          {r.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
