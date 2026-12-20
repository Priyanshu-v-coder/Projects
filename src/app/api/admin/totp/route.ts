import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import QRCode from "qrcode";
import { z } from "zod";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { getClientIpHash } from "@/server/auth/session";
import {
  buildTotpUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  verifyTotpCode,
} from "@/server/auth/totp";
import { getDb } from "@/server/db";
import { business, usersAdmin } from "@/server/db/schema";
import { writeAuditLog } from "@/server/services/audit";

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin", { allowOnboarding: true });
    const body = (await req.json()) as {
      action?: "init_totp" | "confirm_totp" | "change_password";
      code?: string;
      currentPassword?: string;
      newPassword?: string;
    };

    const db = getDb();
    const [admin] = await db
      .select()
      .from(usersAdmin)
      .where(eq(usersAdmin.id, session.userId))
      .limit(1);
    if (!admin) return NextResponse.json({ error: "Admin not found" }, { status: 404 });

    if (body.action === "init_totp") {
      const [biz] = await db
        .select({ name: business.name })
        .from(business)
        .where(eq(business.id, session.businessId))
        .limit(1);
      const secret = generateTotpSecret();
      const encrypted = encryptTotpSecret(secret);
      await db
        .update(usersAdmin)
        .set({ totpSecretEncrypted: encrypted, totpEnabled: false })
        .where(eq(usersAdmin.id, admin.id));

      const uri = buildTotpUri(admin.email, biz?.name ?? "Loyalty", secret);
      const qrDataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
      return NextResponse.json({ qrDataUrl, secret });
    }

    if (body.action === "confirm_totp") {
      if (!admin.totpSecretEncrypted || !body.code) {
        return NextResponse.json({ error: "Initialize 2FA first" }, { status: 400 });
      }
      const secret = decryptTotpSecret(admin.totpSecretEncrypted);
      if (!verifyTotpCode(secret, body.code)) {
        return NextResponse.json({ error: "Invalid 6-digit code" }, { status: 400 });
      }
      const { plainCodes, hashes } = await generateRecoveryCodes(8);
      await db
        .update(usersAdmin)
        .set({
          totpEnabled: true,
          recoveryCodesHashes: hashes,
          updatedAt: new Date(),
        })
        .where(eq(usersAdmin.id, admin.id));

      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: admin.id,
        role: "admin",
        action: "admin.totp_enabled",
        entityType: "users_admin",
        entityId: admin.id,
        ipHash: getClientIpHash(req),
      });

      return NextResponse.json({ ok: true, recoveryCodes: plainCodes });
    }

    if (body.action === "change_password") {
      const parsed = z
        .object({
          currentPassword: z.string().min(1),
          newPassword: z.string().min(12, "Password must be at least 12 characters"),
        })
        .safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid password" },
          { status: 400 }
        );
      }
      const ok = await verifyPassword(admin.passwordHash, parsed.data.currentPassword);
      if (!ok) {
        return NextResponse.json({ error: "Current password incorrect" }, { status: 401 });
      }
      await db
        .update(usersAdmin)
        .set({
          passwordHash: await hashPassword(parsed.data.newPassword),
          mustChangePassword: false,
          updatedAt: new Date(),
        })
        .where(eq(usersAdmin.id, admin.id));

      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: admin.id,
        role: "admin",
        action: "admin.password_changed",
        entityType: "users_admin",
        entityId: admin.id,
        ipHash: getClientIpHash(req),
      });

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return authErrorResponse(err);
  }
}
