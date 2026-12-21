"use client";

import { useEffect, useRef, useState } from "react";
import { Maximize2, X } from "lucide-react";

interface MemberCodeDisplayProps {
  value: string;
  codeType: "code128" | "qr";
  caption: string;
  tapZoomLabel: string;
  closeLabel: string;
  compact?: boolean;
}

export function MemberCodeDisplay({
  value,
  codeType,
  caption,
  tapZoomLabel,
  closeLabel,
  compact = true,
}: MemberCodeDisplayProps) {
  const inlineSvgRef = useRef<SVGSVGElement | null>(null);
  const modalSvgRef = useRef<SVGSVGElement | null>(null);
  const [inlineQr, setInlineQr] = useState<string>("");
  const [modalQr, setModalQr] = useState<string>("");
  const [enlarged, setEnlarged] = useState(false);

  // Lazy-load JsBarcode only when codeType === "code128"
  useEffect(() => {
    if (codeType !== "code128" || !value) return;
    let cancelled = false;
    void import("jsbarcode").then((mod) => {
      if (cancelled) return;
      const JsBarcode = mod.default;
      if (inlineSvgRef.current) {
        try {
          JsBarcode(inlineSvgRef.current, value, {
            format: "CODE128",
            displayValue: false,
            background: "#ffffff",
            lineColor: "#111111",
            width: compact ? 2 : 2.5,
            height: compact ? 42 : 76,
            margin: 8,
          });
        } catch {
          // Ignore invalid transient value
        }
      }
      if (enlarged && modalSvgRef.current) {
        try {
          JsBarcode(modalSvgRef.current, value, {
            format: "CODE128",
            displayValue: false,
            background: "#ffffff",
            lineColor: "#111111",
            width: 3,
            height: 112,
            margin: 14,
          });
        } catch {
          // Ignore
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [value, codeType, compact, enlarged]);

  // Lazy-load qrcode only when codeType === "qr"
  useEffect(() => {
    if (codeType !== "qr" || !value) return;
    let active = true;
    void import("qrcode").then((QRCode) => {
      void QRCode.toString(value, {
        type: "svg",
        errorCorrectionLevel: "M",
        margin: 2,
        width: compact ? 92 : 160,
        color: { dark: "#111111", light: "#ffffff" },
      }).then((svg) => {
        if (active) setInlineQr(svg);
      });
      if (enlarged) {
        void QRCode.toString(value, {
          type: "svg",
          errorCorrectionLevel: "M",
          margin: 2,
          width: 240,
          color: { dark: "#111111", light: "#ffffff" },
        }).then((svg) => {
          if (active) setModalQr(svg);
        });
      }
    });
    return () => {
      active = false;
    };
  }, [value, codeType, compact, enlarged]);

  // Screen Wake Lock while code is enlarged for billing
  useEffect(() => {
    if (!enlarged) return;
    let wakeLock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock) {
      nav.wakeLock
        .request("screen")
        .then((wl) => {
          wakeLock = wl;
        })
        .catch(() => {});
    }
    return () => {
      if (wakeLock) void wakeLock.release().catch(() => {});
    };
  }, [enlarged]);

  const roleLabel =
    codeType === "qr" ? `QR code ${value}` : `Code 128 barcode ${value}`;

  return (
    <>
      <button
        type="button"
        onClick={() => setEnlarged(true)}
        aria-label={`${tapZoomLabel} ${roleLabel}`}
        className="group flex w-full flex-col items-center rounded-2xl border border-brand-line bg-white px-3 py-2 text-center shadow-sm transition hover:border-brand-caramel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-caramel"
      >
        <div className="mb-1 flex w-full items-start justify-between gap-2 text-[11px] font-medium text-brand-muted">
          <span className="min-w-0 flex-1 whitespace-normal text-left leading-tight">
            {caption}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-brand-brown-light">
            <Maximize2 className="h-3 w-3" />
            {tapZoomLabel}
          </span>
        </div>

        <div className="flex w-full items-center justify-center overflow-hidden rounded-lg bg-white">
          {codeType === "qr" ? (
            <div
              role="img"
              aria-label={roleLabel}
              className="flex h-[84px] w-[84px] items-center justify-center [&>svg]:h-full [&>svg]:w-full"
              dangerouslySetInnerHTML={{ __html: inlineQr }}
            />
          ) : (
            <svg
              ref={inlineSvgRef}
              role="img"
              aria-label={roleLabel}
              className="h-auto max-h-[54px] w-full max-w-[300px]"
            />
          )}
        </div>

        <span className="mt-1 font-mono text-xs font-bold tracking-[0.2em] text-[#111111]">
          {value}
        </span>
      </button>

      {enlarged && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={roleLabel}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white p-6"
          onClick={() => setEnlarged(false)}
        >
          <button
            type="button"
            onClick={() => setEnlarged(false)}
            aria-label={closeLabel}
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-brand-sand text-brand-brown"
          >
            <X className="h-5 w-5" />
          </button>

          <p className="mb-4 text-sm font-semibold text-brand-brown">{caption}</p>

          <div className="flex w-full max-w-md items-center justify-center rounded-2xl border-2 border-black/10 bg-white p-5">
            {codeType === "qr" ? (
              <div
                role="img"
                aria-label={roleLabel}
                className="h-[240px] w-[240px] [&>svg]:h-full [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: modalQr }}
              />
            ) : (
              <svg ref={modalSvgRef} role="img" aria-label={roleLabel} className="w-full" />
            )}
          </div>

          <p className="mt-4 font-mono text-xl font-bold tracking-[0.28em] text-black">
            {value}
          </p>
        </div>
      )}
    </>
  );
}
