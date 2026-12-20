"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Coffee, Plus, Trash2, Upload } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { roleFetch } from "@/lib/client-csrf";

interface RewardItem {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
}

export default function AdminRewardsPage() {
  const router = useRouter();
  const [items, setItems] = useState<RewardItem[]>([]);
  const [activeCount, setActiveCount] = useState(0);
  const [maxActive, setMaxActive] = useState(10);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/rewards", { cache: "no-store" });
    if (res.status === 401 || res.status === 403) {
      router.replace("/admin/login");
      return;
    }
    if (res.ok) {
      const json = (await res.json()) as {
        items: RewardItem[];
        activeCount: number;
        maxActive: number;
      };
      setItems(json.items);
      setActiveCount(json.activeCount);
      setMaxActive(json.maxActive);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await roleFetch("admin", "/api/admin/rewards", {
      method: "POST",
      body: JSON.stringify({
        name,
        description: description || null,
        imageUrl: imageUrl || null,
        sortOrder: items.length + 1,
        isActive: activeCount < maxActive,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMsg(json.error ?? "Could not add reward");
      return;
    }
    setName("");
    setDescription("");
    setImageUrl("");
    setMsg("Reward item saved.");
    await load();
  }

  async function handleUploadImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await roleFetch("admin", "/api/admin/upload", {
      method: "POST",
      body: fd,
    });
    const json = (await res.json()) as { url?: string; error?: string };
    if (res.ok && json.url) {
      setImageUrl(json.url);
    } else {
      setMsg(json.error ?? "Upload failed");
    }
  }

  async function toggleActive(item: RewardItem) {
    setMsg(null);
    const res = await roleFetch("admin", "/api/admin/rewards", {
      method: "PATCH",
      body: JSON.stringify({ id: item.id, isActive: !item.isActive }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMsg(json.error ?? "Could not update");
      return;
    }
    await load();
  }

  async function archiveItem(id: string) {
    if (!confirm("Archive this reward item? Past redemptions keep its name snapshot.")) {
      return;
    }
    await roleFetch("admin", "/api/admin/rewards", {
      method: "DELETE",
      body: JSON.stringify({ id }),
    });
    await load();
  }

  return (
    <AdminShell
      title="Rewards Catalog"
      subtitle="Manage the 10 active reward items customers choose from"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-line bg-brand-cream p-4">
          <div className="flex items-center gap-3">
            <span className="rounded-full bg-brand-brown px-4 py-1.5 font-mono text-sm font-bold text-brand-gold">
              {activeCount} / {maxActive} active
            </span>
            {activeCount < 10 && (
              <span className="flex items-center gap-1 text-xs font-semibold text-amber-800">
                <AlertTriangle className="h-4 w-4" />
                Fewer than 10 active items ({activeCount < 3 ? "redemption blocked below 3!" : "recommended 10/10"})
              </span>
            )}
          </div>
        </div>

        {msg && (
          <div className="rounded-xl border border-brand-line bg-brand-sand px-4 py-2 text-xs font-semibold text-brand-brown">
            {msg}
          </div>
        )}

        <form
          onSubmit={handleAdd}
          className="grid gap-3 rounded-2xl border border-brand-line bg-brand-cream p-5 text-xs sm:grid-cols-12"
        >
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Item name (e.g. Ginger Chai)"
            className="h-10 rounded-xl border border-brand-line bg-white px-3 sm:col-span-3"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short description"
            className="h-10 rounded-xl border border-brand-line bg-white px-3 sm:col-span-4"
          />
          <label className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-brand-line bg-white px-3 font-semibold text-brand-brown sm:col-span-3">
            <Upload className="h-3.5 w-3.5" />
            {imageUrl ? "Image Ready" : "Upload Image"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleUploadImage}
              className="hidden"
            />
          </label>
          <button
            type="submit"
            className="inline-flex h-10 items-center justify-center gap-1 rounded-full bg-brand-caramel px-4 font-bold text-brand-brown sm:col-span-2"
          >
            <Plus className="h-4 w-4" /> Add
          </button>
        </form>

        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-7">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-brand-line bg-brand-cream p-3.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-brand-brown">{item.name}</div>
                  {item.description && (
                    <div className="truncate text-brand-muted">{item.description}</div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleActive(item)}
                    className={`rounded-full px-3 py-1 font-bold ${
                      item.isActive
                        ? "bg-emerald-50 text-brand-green"
                        : "bg-brand-sand text-brand-muted"
                    }`}
                  >
                    {item.isActive ? "Active" : "Hidden"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void archiveItem(item.id)}
                    aria-label={`Archive ${item.name}`}
                    className="rounded-full border border-red-200 bg-red-50 p-1.5 text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-3xl border border-brand-line bg-brand-cream p-5 lg:col-span-5">
            <h2 className="font-serif text-lg font-bold text-brand-brown">
              Customer Sheet Preview
            </h2>
            <p className="mb-3 text-xs text-brand-muted">
              Only active items appear here (max 10).
            </p>
            <div className="space-y-2">
              {items
                .filter((i) => i.isActive)
                .slice(0, 10)
                .map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 rounded-xl border border-brand-line bg-white p-2.5 text-xs"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-sand text-brand-brown">
                      <Coffee className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="font-bold text-brand-brown">{item.name}</div>
                      {item.description && (
                        <div className="text-[11px] text-brand-muted">
                          {item.description}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
