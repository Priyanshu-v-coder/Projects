"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function BottomSheet({
  open,
  onClose,
  title,
  closeLabel = "Close",
  footer,
  children,
}: BottomSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[1px] sm:items-center"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-3xl bg-brand-cream p-5 text-brand-text shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex shrink-0 items-center justify-between border-b border-brand-line pb-3">
          <h2 className="font-serif text-lg font-bold text-brand-brown">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`${closeLabel} ${title}`}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-sand text-brand-brown hover:bg-brand-gold"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && (
          <div className="mt-3 shrink-0 border-t border-brand-line bg-brand-cream pt-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
