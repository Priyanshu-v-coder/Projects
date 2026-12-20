"use client";

import { useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import { Maximize2, X } from "lucide-react";

interface Code128BarcodeProps {
  value: string;
  caption?: string;
  compact?: boolean;
}

export function Code128Barcode({
  value,
  caption = "Show this to the cashier",
  compact = false,
}: Code128BarcodeProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const modalSvgRef = useRef<SVGSVGElement | null>(null);
  const [enlarged, setEnlarged] = useState(false);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    JsBarcode(svgRef.current, value, {
      format: "CODE128",
      lineColor: "#000000",
      background: "#ffffff",
      width: compact ? 1.8 : 2.1,
      height: compact ? 42 : 52,
      displayValue: false,
      margin: 10,
    });
  }, [value, compact]);

  useEffect(() => {
    if (!enlarged || !modalSvgRef.current || !value) return;
    JsBarcode(modalSvgRef.current, value, {
      format: "CODE128",
      lineColor: "#000000",
      background: "#ffffff",
      width: 2.6,
      height: 86,
      displayValue: false,
      margin: 16,
    });

    // Request Screen Wake Lock while enlarged at counter
    let sentinel: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock) {
      void nav.wakeLock
        .request("screen")
        .then((s) => {
          sentinel = s;
        })
        .catch(() => {});
    }

    return () => {
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, [enlarged, value]);

  return (
    <>
      <button
        type="button"
        onClick={() => setEnlarged(true)}
        aria-label={`Enlarge barcode ${value}`}
        className="group flex w-full flex-col items-center rounded-2xl border border-brand-line bg-white px-3 py-2 text-center shadow-sm transition hover:border-brand-caramel focus:outline-none focus:ring-2 focus:ring-brand-caramel"
      >
        <div className="flex w-full items-center justify-between text-[11px] text-brand-muted">
          <span>{caption}</span>
          <span className="inline-flex items-center gap-1 font-medium text-brand-brown-light">
            <Maximize2 className="h-3 w-3" /> Tap to zoom
          </span>
        </div>
        <svg ref={svgRef} className="mt-1 max-w-full" role="img" aria-label={`Code 128 barcode ${value}`} />
        <div className="mt-0.5 font-mono text-xs font-bold tracking-[0.22em] text-black">
          {value}
        </div>
      </button>

      {enlarged && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Enlarged member barcode"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 p-4"
          onClick={() => setEnlarged(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-600">
                Keep screen bright for cashier scan
              </span>
              <button
                type="button"
                onClick={() => setEnlarged(false)}
                aria-label="Close barcode"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-800 hover:bg-gray-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <svg ref={modalSvgRef} className="mx-auto w-full" />
            <div className="mt-3 font-mono text-lg font-bold tracking-[0.28em] text-black">
              {value}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
