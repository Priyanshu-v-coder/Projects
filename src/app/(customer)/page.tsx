import { and, eq } from "drizzle-orm";
import { validateRoleSession } from "@/server/auth/session";
import { getEnv } from "@/server/config/env";
import { ensureDbReady } from "@/server/db";
import { termsVersions } from "@/server/db/schema";
import {
  getCustomerCardView,
  getDefaultBusinessAndSettings,
} from "@/server/services/customer-service";
import { CustomerAuthScreen } from "@/components/customer/CustomerAuthScreen";
import { SingleScreenCard } from "@/components/customer/SingleScreenCard";

export const dynamic = "force-dynamic";

export default async function CustomerHomePage() {
  const session = await validateRoleSession("customer");
  if (session) {
    try {
      const view = await getCustomerCardView(session.userId, session.businessId);
      return <SingleScreenCard initialData={view} />;
    } catch {
      // Session user missing/deleted -> fall through to login
    }
  }

  const db = await ensureDbReady();
  const { biz, cfg } = await getDefaultBusinessAndSettings();
  const [terms] = await db
    .select()
    .from(termsVersions)
    .where(and(eq(termsVersions.businessId, biz.id), eq(termsVersions.isCurrent, true)))
    .limit(1);

  return (
    <CustomerAuthScreen
      businessName={biz.name}
      tagline={biz.tagline}
      pinLength={cfg.pinLength}
      welcomeStampEnabled={cfg.welcomeStampEnabled}
      stampsRequired={cfg.stampsRequired}
      termsHtml={terms?.bodyHtmlSanitized ?? ""}
      termsVersion={terms?.version ?? 1}
      turnstileSiteKey={getEnv().turnstileSiteKey || undefined}
    />
  );
}
