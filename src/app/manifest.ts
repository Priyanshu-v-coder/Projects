import type { MetadataRoute } from "next";
import { ensureDbReady } from "@/server/db";
import { business, DEFAULT_BRAND_THEME } from "@/server/db/schema";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  let name = "Digital Loyalty Card";
  let theme = DEFAULT_BRAND_THEME;
  try {
    const db = await ensureDbReady();
    const [biz] = await db
      .select({ name: business.name, theme: business.theme })
      .from(business)
      .limit(1);
    if (biz?.name) name = `${biz.name} Loyalty`;
    if (biz?.theme) theme = biz.theme;
  } catch {
    // fallback
  }

  return {
    name,
    short_name: name.slice(0, 12),
    description: "Digital stamp card loyalty system.",
    start_url: "/",
    display: "standalone",
    background_color: theme.bg,
    theme_color: theme.brown,
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
