import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import {
  customerPinChangeSchema,
  customerProfileUpdateSchema,
} from "@/lib/validation/schemas";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import {
  attachSessionCookies,
  createRoleSession,
  getClientIpHash,
  revokeAllUserSessions,
} from "@/server/auth/session";
import { getDb } from "@/server/db";
import { customers } from "@/server/db/schema";
import { writeAuditLog } from "@/server/services/audit";
import { getDefaultBusinessAndSettings } from "@/server/services/customer-service";

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "customer");
    const parsed = customerPinChangeSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid PIN format" }, { status: 400 });
    }

    const { cfg } = await getDefaultBusinessAndSettings();
    const pinRegex = new RegExp(`^\\d{${cfg.pinLength}}$`);
    if (!pinRegex.test(parsed.data.newPin)) {
      return NextResponse.json(
        { error: `New PIN must be exactly ${cfg.pinLength} digits` },
        { status: 400 }
      );
    }

    const db = getDb();
    const [cust] = await db
      .select({ id: customers.id, pinHash: customers.pinHash })
      .from(customers)
      .where(eq(customers.id, session.userId))
      .limit(1);

    if (!cust || !(await verifyPassword(cust.pinHash, parsed.data.currentPin))) {
      return NextResponse.json({ error: "Current PIN is incorrect" }, { status: 401 });
    }

    const newHash = await hashPassword(parsed.data.newPin);
    await db
      .update(customers)
      .set({ pinHash: newHash, updatedAt: new Date() })
      .where(eq(customers.id, cust.id));

    await revokeAllUserSessions("customer", cust.id);
    const rotated = await createRoleSession({
      businessId: session.businessId,
      role: "customer",
      userId: cust.id,
      ipHash: getClientIpHash(req),
      userAgent: req.headers.get("user-agent"),
    });

    await writeAuditLog(db, {
      businessId: session.businessId,
      actorId: cust.id,
      role: "customer",
      action: "customer.pin_changed",
      entityType: "customer",
      entityId: cust.id,
      ipHash: getClientIpHash(req),
    });

    const res = NextResponse.json({ ok: true });
    attachSessionCookies(res.cookies, "customer", rotated, req);
    return res;
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "customer");
    const parsed = customerProfileUpdateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid name" }, { status: 400 });
    }

    const db = getDb();
    await db
      .update(customers)
      .set({ name: parsed.data.name, updatedAt: new Date() })
      .where(eq(customers.id, session.userId));

    return NextResponse.json({ ok: true });
  } catch (err) {
    return authErrorResponse(err);
  }
}
