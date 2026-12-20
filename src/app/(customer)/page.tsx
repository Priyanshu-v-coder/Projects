import { and, eq } from "drizzle-orm";
import { validateRoleSession } from "@/server/auth/session";
import { getEnv } from "@/server/config/env";
import { ensureDbReady } from "@/server/db";
import { termsVersions } from "@/server/db/schema";
import { getPublishedContentBundle } from "@/server/services/content-service";
import {
  getCustomerCardView,
  getDefaultBusinessAndSettings,
} from "@/server/services/customer-service";
import { CustomerAuthScreen } from "@/components/customer/CustomerAuthScreen";
import { LandingSections } from "@/components/customer/LandingSections";
import { SingleScreenCard } from "@/components/customer/SingleScreenCard";

export const dynamic = "force-dynamic";

export default async function CustomerHomePage() {
  const session = await validateRoleSession("customer");
  if (session) {
    try {
      const view = await getCustomerCardView(session.userId, session.businessId);
      return <SingleScreenCard initialData={view} />;
    } catch {
      // Session user missing/deleted -> fall through to landing/auth
    }
  }

  const db = await ensureDbReady();
  const { biz, cfg } = await getDefaultBusinessAndSettings(db);
  const [terms] = await db
    .select()
    .from(termsVersions)
    .where(and(eq(termsVersions.businessId, biz.id), eq(termsVersions.isCurrent, true)))
    .limit(1);
  const content = await getPublishedContentBundle(biz.id, db);

  return (
    <div className="min-h-[100dvh] bg-brand-bg">
      <CustomerAuthScreen
        businessName={biz.name}
        tagline={biz.tagline}
        pinLength={cfg.pinLength}
        welcomeStampEnabled={cfg.welcomeStampEnabled}
        stampsRequired={cfg.stampsRequired}
        rewardPickCount={cfg.rewardPickCount}
        termsHtml={terms?.bodyHtmlSanitized ?? ""}
        termsVersion={terms?.version ?? 1}
        turnstileSiteKey={getEnv().turnstileSiteKey || undefined}
        content={content}
      />
      <LandingSections sections={content.sections} />
    </div>
  );
}
