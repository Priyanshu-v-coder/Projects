"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff } from "lucide-react";
import { t, type ContentBundle } from "@/lib/content/registry";

interface BarcodeScannerProps {
  onDetected: (code: string) => void;
  content?: ContentBundle | null;
}

interface NativeBarcodeDetector {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
}

export function BarcodeScanner({ onDetected, content }: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [active, setActive] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let zxingStop: (() => void) | null = null;

    async function start() {
      setErrMsg(null);
      try {
        const win = window as Window & {
          BarcodeDetector?: new (opts: { formats: string[] }) => NativeBarcodeDetector;
        };

        if (win.BarcodeDetector && navigator.mediaDevices?.getUserMedia) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "environment" },
            audio: false,
          });
          if (cancelled || !videoRef.current) {
            stream.getTracks().forEach((tr) => tr.stop());
            return;
          }
          videoRef.current.srcObject = stream;
          await videoRef.current.play();

          const detector = new win.BarcodeDetector({
            formats: ["code_128", "qr_code"],
          });

          const tick = async () => {
            if (cancelled || !videoRef.current) return;
            try {
              const hits = await detector.detect(videoRef.current);
              const val = hits[0]?.rawValue?.trim();
              if (val) {
                onDetectedRef.current(val);
                setActive(false);
                return;
              }
            } catch {
              // ignore frame error
            }
            rafId = requestAnimationFrame(() => void tick());
          };
          rafId = requestAnimationFrame(() => void tick());
          return;
        }

        // Lazy fallback to @zxing/browser (needed on iPhone Safari)
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (cancelled || !videoRef.current) return;
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromVideoDevice(
          undefined,
          videoRef.current,
          (result) => {
            if (result && !cancelled) {
              onDetectedRef.current(result.getText());
              setActive(false);
            }
          }
        );
        zxingStop = () => controls.stop();
      } catch {
        if (!cancelled) {
          setErrMsg(t(content, "cashier.camera_denied"));
          setActive(false);
        }
      }
    }

    void start();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (zxingStop) zxingStop();
      if (stream) {
        stream.getTracks().forEach((tr) => tr.stop());
      }
    };
  }, [active, content]);

  return (
    <div>
      <button
        type="button"
        onClick={() => setActive((p) => !p)}
        className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full text-sm font-bold transition ${
          active
            ? "bg-red-600 text-white hover:bg-red-700"
            : "bg-brand-brown text-brand-gold hover:bg-brand-brown-light"
        }`}
      >
        {active ? (
          <>
            <CameraOff className="h-5 w-5" />
            {t(content, "cashier.scan_stop_btn")}
          </>
        ) : (
          <>
            <Camera className="h-5 w-5" />
            {t(content, "cashier.scan_btn")}
          </>
        )}
      </button>

      {active && (
        <div className="mt-3 overflow-hidden rounded-2xl border border-brand-line bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            className="aspect-video w-full object-cover"
          />
        </div>
      )}

      {errMsg && (
        <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {errMsg}
        </div>
      )}
    </div>
  );
}
