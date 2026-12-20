import { NextResponse } from "next/server";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getDb } from "@/server/db";
import {
  auditLog,
  business,
  customers,
  redemptionItems,
  redemptions,
  stampEvents,
  usersCashier,
} from "@/server/db/schema";

function escapeCsv(val: unknown): string {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const { searchParams } = new URL(req.url);
    const db = getDb();

    if (searchParams.get("format") === "csv") {
      const members = await db
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.businessId, session.businessId),
            isNull(customers.deletedAt)
          )
        )
        .orderBy(desc(customers.createdAt));

      const header = [
        "Member Code",
        "Name",
        "Phone E164",
        "Status",
        "Lifetime Stamps",
        "Joined At",
      ];
      const lines = members.map((m) =>
        [
          escapeCsv(m.memberCode),
          escapeCsv(m.name),
          escapeCsv(m.phoneE164),
          escapeCsv(m.status),
          escapeCsv(m.lifetimeStamps),
          escapeCsv(m.createdAt.toISOString()),
        ].join(",")
      );
      const [biz] = await db
        .select({ slug: business.slug })
        .from(business)
        .where(eq(business.id, session.businessId))
        .limit(1);
      const slug = biz?.slug ?? "loyalty";
      return new NextResponse([header.join(","), ...lines].join("\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${slug}-members-report.csv"`,
        },
      });
    }

    if (searchParams.get("audit") === "1") {
      const logs = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.businessId, session.businessId))
        .orderBy(desc(auditLog.at))
        .limit(100);
      return NextResponse.json({ auditLogs: logs });
    }

    const visitsByDay = await db
      .select({
        localDate: stampEvents.localDate,
        count: sql<number>`COUNT(*)`,
      })
      .from(stampEvents)
      .where(
        and(
          eq(stampEvents.businessId, session.businessId),
          eq(stampEvents.type, "earn"),
          eq(stampEvents.voided, false)
        )
      )
      .groupBy(stampEvents.localDate)
      .orderBy(desc(stampEvents.localDate))
      .limit(14);

    const stampsByCashier = await db
      .select({
        cashierName: usersCashier.name,
        count: sql<number>`COUNT(*)`,
      })
      .from(stampEvents)
      .innerJoin(usersCashier, eq(usersCashier.id, stampEvents.actorId))
      .where(
        and(
          eq(stampEvents.businessId, session.businessId),
          eq(stampEvents.actorType, "cashier"),
          eq(stampEvents.type, "earn"),
          eq(stampEvents.voided, false)
        )
      )
      .groupBy(usersCashier.name);

    const topRewards = await db
      .select({
        itemName: redemptionItems.itemNameSnapshot,
        count: sql<number>`COUNT(*)`,
      })
      .from(redemptionItems)
      .innerJoin(redemptions, eq(redemptions.id, redemptionItems.redemptionId))
      .where(
        and(
          eq(redemptions.businessId, session.businessId),
          eq(redemptions.status, "fulfilled")
        )
      )
      .groupBy(redemptionItems.itemNameSnapshot)
      .orderBy(desc(sql`COUNT(*)`))
      .limit(10);

    const [totalCust] = await db
      .select({ cnt: sql<number>`COUNT(*)` })
      .from(customers)
      .where(
        and(eq(customers.businessId, session.businessId), isNull(customers.deletedAt))
      );

    const repeatRows = await db
      .select({ customerId: stampEvents.customerId })
      .from(stampEvents)
      .where(
        and(
          eq(stampEvents.businessId, session.businessId),
          eq(stampEvents.type, "earn"),
          eq(stampEvents.voided, false)
        )
      )
      .groupBy(stampEvents.customerId)
      .having(sql`COUNT(*) >= 2`);

    const totalMembers = Number(totalCust?.cnt ?? 0);
    const repeatCustomerPct =
      totalMembers > 0 ? Math.round((repeatRows.length / totalMembers) * 100) : 0;

    return NextResponse.json({
      visitsByDay: visitsByDay.map((v) => ({
        localDate: v.localDate,
        count: Number(v.count),
      })),
      stampsByCashier: stampsByCashier.map((s) => ({
        cashierName: s.cashierName,
        count: Number(s.count),
      })),
      topRewards: topRewards.map((r) => ({
        itemName: r.itemName,
        count: Number(r.count),
      })),
      repeatCustomerPct,
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}
