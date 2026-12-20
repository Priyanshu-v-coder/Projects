import { scrubPii } from "@/lib/logger";
import type { AppDatabase } from "@/server/db";
import { auditLog } from "@/server/db/schema";

type DbOrTx = Pick<AppDatabase, "insert">;

export async function writeAuditLog(
  db: DbOrTx,
  params: {
    businessId: string;
    actorId?: string | null;
    role: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    before?: unknown;
    after?: unknown;
    ipHash?: string | null;
  }
) {
  await db.insert(auditLog).values({
    businessId: params.businessId,
    actorId: params.actorId ?? null,
    role: params.role,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId ?? null,
    beforeJson: params.before !== undefined ? scrubPii(params.before) : null,
    afterJson: params.after !== undefined ? scrubPii(params.after) : null,
    ipHash: params.ipHash ?? null,
  });
}
