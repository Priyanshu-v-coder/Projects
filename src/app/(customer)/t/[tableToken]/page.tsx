import { and, eq } from "drizzle-orm";
import { validateRoleSession } from "@/server/auth/session";
import { getEnv } from "@/server/config/env";
import { ensureDbReady } from "@/server/db";
import { tables, termsVersions } from "@/server/db/schema";
import { getPublishedContentBundle } from "@/server/services/content-service";
import {
  getCustomerCardView,
  getDefaultBusinessAndSettings,
} from "@/server/services/customer-service";
import { CustomerAuthScreen } from "@/components/customer/CustomerAuthScreen";
import { SingleScreenCard } from "@/components/customer/SingleScreenCard";

export const dynamic = "force-dynamic";

export default async function TableEntryPage({
  params,
}: {
  params: Promise<{ tableToken: string }>;
}) {
  const { tableToken } = await params;
  const db = await ensureDbReady();
  const [tbl] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.token, tableToken), eq(tables.isActive, true)))
    .limit(1);

  const session = await validateRoleSession("customer");
  if (session) {
    try {
      const view = await getCustomerCardView(session.userId, session.businessId);
      return <SingleScreenCard initialData={view} tableLabel={tbl?.label ?? null} />;
    } catch {
      // Fall through to auth
    }
  }

  const { biz, cfg } = await getDefaultBusinessAndSettings(db);
  const [terms] = await db
    .select()
    .from(termsVersions)
    .where(and(eq(termsVersions.businessId, biz.id), eq(termsVersions.isCurrent, true)))
    .limit(1);
  const content = await getPublishedContentBundle(biz.id, db);

  return (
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
      tableToken={tbl ? tableToken : undefined}
      tableLabel={tbl?.label ?? null}
      content={content}
    />
  );
}
