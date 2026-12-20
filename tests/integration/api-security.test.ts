import { afterAll, beforeAll, describe, expect, it } from "vitest";
import JsBarcode from "jsbarcode";
import {
  BinaryBitmap,
  Code128Reader,
  HybridBinarizer,
  RGBLuminanceSource,
} from "@zxing/library";
import { eq } from "drizzle-orm";
import { generateMemberCode } from "@/lib/codes/crockford";
import { getEnv } from "@/server/config/env";
import { createRoleSession, ROLE_COOKIE_NAMES } from "@/server/auth/session";
import { registerCustomer } from "@/server/services/customer-service";
import {
  adjustStamps,
  createPendingRedemption,
} from "@/server/services/loyalty-engine";
import { rewardItems, settings, usersAdmin, usersCashier } from "@/server/db/schema";
import { POST as adminRewardsPost } from "@/app/api/admin/rewards/route";
import { POST as cashierStampPost } from "@/app/api/cashier/stamp/route";
import { DELETE as customerRedeemDelete } from "@/app/api/customer/redemptions/route";
import { GET as healthGet } from "@/app/api/health/route";
import { POST as cronPost } from "@/app/api/cron/daily/route";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

describe("Phase 8: API Authorization Matrix, IDOR, Catalog Limit, Cron, Health & Code128 Scan", () => {
  let ctx: TestDbContext;
  let cashierId: string;
  let adminId: string;

  beforeAll(async () => {
    ctx = await createTestDb({ includeDemo: true });
    await ctx.db
      .update(settings)
      .set({ welcomeStampEnabled: true, minBillAmountPaise: 0, minBillAmount: "0" })
      .where(eq(settings.businessId, ctx.businessId));
    const [cashier] = await ctx.db.select().from(usersCashier).limit(1);
    const [adm] = await ctx.db.select().from(usersAdmin).limit(1);
    cashierId = cashier!.id;
    adminId = adm!.id;
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it("blocks IDOR: customer B cannot cancel customer A's pending redemption", async () => {
    const custA = await registerCustomer(
      {
        name: "Cust A",
        phoneRaw: "9400010001",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "ipA",
      },
      ctx.db
    );
    const custB = await registerCustomer(
      {
        name: "Cust B",
        phoneRaw: "9400010002",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "ipB",
      },
      ctx.db
    );

    await adjustStamps(
      {
        businessId: ctx.businessId,
        customerId: custA.customer.id,
        adminId,
        delta: 11,
        reason: "IDOR test setup",
      },
      ctx.db
    );

    const items = await ctx.db
      .select()
      .from(rewardItems)
      .where(eq(rewardItems.businessId, ctx.businessId));

    const pending = await createPendingRedemption(
      {
        businessId: ctx.businessId,
        customerId: custA.customer.id,
        rewardItemIds: [items[0]!.id, items[1]!.id, items[2]!.id],
      },
      ctx.db
    );

    const sessB = await createRoleSession(
      {
        businessId: ctx.businessId,
        role: "customer",
        userId: custB.customer.id,
        ipHash: "ipB",
      },
      ctx.db
    );

    const req = new Request("http://localhost:3000/api/customer/redemptions", {
      method: "DELETE",
      headers: {
        origin: "http://localhost:3000",
        cookie: `${ROLE_COOKIE_NAMES.customer}=${sessB.rawToken}`,
        "x-csrf-token": sessB.rawCsrfToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ redemptionId: pending.redemption.id }),
    });

    const res = await customerRedeemDelete(req);
    expect(res.status).toBe(403);
  });

  it("blocks privilege escalation: cashier cannot call admin rewards and customer cannot stamp", async () => {
    const cashierSess = await createRoleSession(
      {
        businessId: ctx.businessId,
        role: "cashier",
        userId: cashierId,
        ipHash: "ipC",
      },
      ctx.db
    );

    const reqAdminWithCashier = new Request("http://localhost:3000/api/admin/rewards", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie: `${ROLE_COOKIE_NAMES.cashier}=${cashierSess.rawToken}`,
        "x-csrf-token": cashierSess.rawCsrfToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "Hack Item", isActive: true }),
    });
    const res1 = await adminRewardsPost(reqAdminWithCashier);
    expect(res1.status).toBe(401);

    const cust = await registerCustomer(
      {
        name: "Cust C",
        phoneRaw: "9400010003",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "ipC",
      },
      ctx.db
    );
    const custSess = await createRoleSession(
      {
        businessId: ctx.businessId,
        role: "customer",
        userId: cust.customer.id,
        ipHash: "ipC",
      },
      ctx.db
    );

    const reqCashierWithCust = new Request("http://localhost:3000/api/cashier/stamp", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie: `${ROLE_COOKIE_NAMES.customer}=${custSess.rawToken}`,
        "x-csrf-token": custSess.rawCsrfToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        customerId: cust.customer.id,
        idempotencyKey: "cust-self-stamp-hack",
      }),
    });
    const res2 = await cashierStampPost(reqCashierWithCust);
    expect(res2.status).toBe(401);
  });

  it("enforces max 10 active reward items on admin catalog", async () => {
    const adminSess = await createRoleSession(
      {
        businessId: ctx.businessId,
        role: "admin",
        userId: adminId,
        ipHash: "ipA",
      },
      ctx.db
    );

    const req = new Request("http://localhost:3000/api/admin/rewards", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie: `${ROLE_COOKIE_NAMES.admin}=${adminSess.rawToken}`,
        "x-csrf-token": adminSess.rawCsrfToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "11th Item Should Fail",
        isActive: true,
        sortOrder: 11,
      }),
    });
    const res = await adminRewardsPost(req);
    expect(res.status).toBe(409);
  });

  it("verifies health and cron endpoints", async () => {
    const hRes = await healthGet();
    expect(hRes.status).toBe(200);

    const badCron = await cronPost(
      new Request("http://localhost:3000/api/cron/daily", {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret" },
      })
    );
    expect(badCron.status).toBe(401);

    const okCron = await cronPost(
      new Request("http://localhost:3000/api/cron/daily", {
        method: "POST",
        headers: { authorization: `Bearer ${getEnv().cronSecret}` },
      })
    );
    expect(okCron.status).toBe(200);
    const json = (await okCron.json()) as { ok: boolean; mismatches: number };
    expect(json.ok).toBe(true);
    expect(json.mismatches).toBe(0);
  });

  it("decodes JsBarcode-generated Code 128 barcode cleanly at small size and dimmed screen brightness", () => {
    const code = generateMemberCode();
    const out: { encodings?: Array<{ data: string }> } = {};
    JsBarcode(out, code, { format: "CODE128", displayValue: false });
    const bits = out.encodings?.[0]?.data ?? "";
    expect(bits.length).toBeGreaterThan(50);

    // Render 2px-wide modules + quiet zones at dimmed contrast (bars=35, bg=145)
    const moduleWidth = 2;
    const quiet = 20;
    const width = quiet * 2 + bits.length * moduleWidth;
    const height = 42;
    const rgba = new Int32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bitIdx = Math.floor((x - quiet) / moduleWidth);
        const isBar =
          x >= quiet && bitIdx >= 0 && bitIdx < bits.length && bits[bitIdx] === "1";
        const lum = isBar ? 35 : 145;
        rgba[y * width + x] = (0xff << 24) | (lum << 16) | (lum << 8) | lum;
      }
    }

    const source = new RGBLuminanceSource(rgba, width, height);
    const bitmap = new BinaryBitmap(new HybridBinarizer(source));
    const decoded = new Code128Reader().decode(bitmap);
    expect(decoded.getText()).toBe(code);
  });
});
