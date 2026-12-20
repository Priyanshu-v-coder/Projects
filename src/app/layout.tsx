import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { ensureDbReady } from "@/server/db";
import { business, DEFAULT_BRAND_THEME } from "@/server/db/schema";
import "./globals.css";

export const viewport: Viewport = {
  themeColor: "#38251d",
  width: "device-width",
  initialScale: 1,
};

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  let brandName = "Digital Loyalty Card";
  try {
    const db = await ensureDbReady();
    const [biz] = await db.select({ name: business.name }).from(business).limit(1);
    if (biz?.name) brandName = `${biz.name} | Digital Loyalty Card`;
  } catch {
    // Fallback if DB is unavailable at build time
  }
  return {
    title: brandName,
    description: "Collect stamps and unlock curated rewards.",
    manifest: "/manifest.webmanifest",
    icons: { icon: "/icon.svg", apple: "/icon.svg" },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  let theme = DEFAULT_BRAND_THEME;
  try {
    const db = await ensureDbReady();
    const [biz] = await db.select({ theme: business.theme }).from(business).limit(1);
    if (biz?.theme) theme = biz.theme;
  } catch {
    // Use defaults if DB not yet migrated during static build
  }

  const cssVars = {
    "--brand-bg": theme.bg,
    "--brand-cream": theme.cream,
    "--brand-sand": theme.sand,
    "--brand-brown": theme.brown,
    "--brand-brown-light": theme.brownLight,
    "--brand-caramel": theme.caramel,
    "--brand-gold": theme.gold,
    "--brand-text": theme.text,
    "--brand-muted": theme.muted,
    "--brand-line": theme.line,
    "--brand-green": theme.green,
  } as React.CSSProperties;

  return (
    <html lang="en" style={cssVars}>
      <body className="min-h-[100dvh] bg-brand-bg text-brand-text antialiased">
        {children}
        <Script id="sw-register" strategy="afterInteractive">
          {`if ('serviceWorker' in navigator) { navigator.serviceWorker.register('/sw.js').catch(() => {}); }`}
        </Script>
      </body>
    </html>
  );
}
