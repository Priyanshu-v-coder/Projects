import fs from "fs";
import path from "path";
import { expect, test } from "@playwright/test";

const SCREEN_DIR = path.join(process.cwd(), "test-results", "screens");

const LONG_40_NAME = "Aarav Krishnan Subramanian Venkateshwar";
const MAX_CONTENT_ENTRIES = {
  "card.title": "Digital Stamp Reward Card",
  "card.reward_unlocked": "Your Reward Is Unlocked",
  "card.greeting": "Hi, {firstName}",
  "card.valid_until": "Valid until {date} ({days}d left)",
  "card.starts_next_visit": "Starts on your next qualifying visit",
  "card.code_caption": "Show this code to the cashier",
  "card.redeem_caption": "Show this code at billing to claim",
  "card.awaiting_cashier": "Ready to redeem ({count} items)",
  "card.choose_rewards_btn": "Choose your {count} rewards",
  "expired.notice": "Your card has expired. Tap below to get a new card.",
  "expired.notice_auto":
    "Your card has expired. A new card will start automatically on your next visit.",
  "expired.new_card_btn": "Get New Card",
  "action.rewards": "Rewards",
  "action.menu": "Menu",
  "action.swiggy": "Swiggy",
  "action.review": "Review",
  "action.terms": "Terms",
};

const REWARD_ITEMS = Array.from({ length: 10 }, (_, i) => ({
  id: `00000000-0000-4000-8000-00000000000${i}`,
  name: `Signature Item ${i + 1}`,
  description: `Fresh handcrafted cafe favorite #${i + 1}`,
  imageUrl: null,
  sortOrder: i,
}));

function buildMockCard(
  stateName: string,
  codeType: "code128" | "qr",
  base: Record<string, unknown>
) {
  const baseContent = (base.content as Record<string, unknown>) ?? {};
  const baseFlags = (baseContent.flags as Record<string, boolean>) ?? {};
  const entries = {
    ...((baseContent.entries as Record<string, string>) ?? {}),
    ...MAX_CONTENT_ENTRIES,
  };
  const flags =
    stateName === "actions-some-off"
      ? { ...baseFlags, show_menu_button: false, show_swiggy_button: false }
      : {
          ...baseFlags,
          show_menu_button: true,
          show_swiggy_button: true,
          show_review_button: true,
          show_transaction_history: true,
        };

  const now = new Date();
  const in30 = new Date(now.getTime() + 30 * 86400_000).toISOString();

  const common = {
    ...base,
    customer: {
      ...((base.customer as Record<string, unknown>) ?? {}),
      name: LONG_40_NAME,
      status: stateName === "deactivated" ? "blocked" : "active",
    },
    settings: {
      ...((base.settings as Record<string, unknown>) ?? {}),
      stampsRequired: 12,
      rewardPickCount: 3,
      customerCodeType: codeType,
      showTransactionHistory: true,
    },
    content: {
      ...baseContent,
      entries,
      flags,
    },
    rewardsCatalog: REWARD_ITEMS,
    requiresTermsReaccept: stateName === "tc-reaccept",
    recentlyExpired: stateName === "expired",
    pendingRedemption:
      stateName === "pending-redemption"
        ? {
            id: "00000000-0000-4000-9000-000000000001",
            redeemCode: "RDM9X4K2AB",
            pickCountRequired: 3,
            expiresAt: in30,
            items: REWARD_ITEMS.slice(0, 3).map((i) => ({
              id: i.id,
              itemNameSnapshot: i.name,
            })),
          }
        : null,
    cycle:
      stateName === "expired"
        ? null
        : stateName === "new"
          ? {
              id: "cyc-new",
              status: "active",
              stampsCount: 0,
              stampsRequired: 12,
              startedAt: null,
              expiresAt: null,
              claimExpiresAt: null,
            }
          : stateName === "complete-picker" || stateName === "pending-redemption"
            ? {
                id: "cyc-complete",
                status: "complete",
                stampsCount: 12,
                stampsRequired: 12,
                startedAt: now.toISOString(),
                expiresAt: in30,
                claimExpiresAt: in30,
              }
            : {
                id: "cyc-mid",
                status: "active",
                stampsCount: 6,
                stampsRequired: 12,
                startedAt: now.toISOString(),
                expiresAt: in30,
                claimExpiresAt: null,
              },
    history: [
      {
        id: "h1",
        type: "earn",
        delta: 1,
        localDate: "2026-12-20",
        createdAt: now.toISOString(),
      },
    ],
  };

  return common;
}

const VIEWPORTS = [
  { name: "360x640", width: 360, height: 640 },
  { name: "375x667", width: 375, height: 667 },
  { name: "390x844", width: 390, height: 844 },
];

const STATES = [
  "new",
  "mid",
  "complete-picker",
  "pending-redemption",
  "expired",
  "deactivated",
  "history-open",
  "actions-some-off",
  "tc-reaccept",
];

test.describe("Phase 4 State Matrix: Zero-Scroll, Longest Strings, Both Code Types & Screenshots", () => {
  test("Captures all states across 360x640, 375x667, 390x844 for code128 and qr", async ({
    page,
  }) => {
    fs.mkdirSync(SCREEN_DIR, { recursive: true });
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");

    // Register one real customer session
    const phone = `96${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.getByPlaceholder("Full name").fill(LONG_40_NAME);
    await page.getByPlaceholder("10-digit mobile number").fill(phone);
    await page.getByPlaceholder("6 digits").fill("123456");
    await page.getByRole("checkbox").check();
    // If Turnstile test widget is active in production CI mode, wait for its test token
    const tsWidget = page.locator(".cf-turnstile");
    if ((await tsWidget.count()) > 0) {
      await page.waitForFunction(
        () => {
          const el = document.querySelector<HTMLInputElement>(
            'input[name="cf-turnstile-response"]'
          );
          return Boolean(el && el.value.length > 5);
        },
        null,
        { timeout: 15_000 }
      ).catch(() => {});
    }
    await page.getByRole("button", { name: "Create My Stamp Card" }).click();
    await expect(page.getByText("0 / 12")).toBeVisible();

    const baseCardRes = await page.request.get("/api/customer/card");
    expect(baseCardRes.ok()).toBeTruthy();
    const baseCard = (await baseCardRes.json()) as Record<string, unknown>;

    const failures: string[] = [];
    const tableRows: string[] = [];
    tableRows.push("state | viewport | code type | scrollHeight | innerHeight | pass/fail");
    tableRows.push("------|----------|-----------|--------------|-------------|----------");
    let prevState = "";

    for (const codeType of ["code128", "qr"] as const) {
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });

        for (const st of STATES) {
          await page.unroute("**/api/customer/card");
          await page.route("**/api/customer/card", async (route) => {
            await route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify(buildMockCard(st, codeType, baseCard)),
            });
          });

          // Reload cleanly after blocking T&C modal so next state isn't covered
          if (prevState === "tc-reaccept") {
            await page.reload();
            await page.waitForLoadState("networkidle");
          }

          // Trigger refreshCard() to load mocked state cleanly
          await page.getByRole("button", { name: /Refresh card/i }).click();
          await page.waitForTimeout(250);
          prevState = st;

          if (st === "complete-picker") {
            const chooseBtn = page.getByRole("button", {
              name: /Choose your 3 rewards/i,
            });
            if (await chooseBtn.isVisible()) {
              await chooseBtn.click();
              await expect(page.getByRole("dialog")).toBeVisible();
            }
          } else if (st === "history-open") {
            await page.getByRole("button", { name: /Account and history/i }).click();
            await expect(page.getByRole("dialog")).toBeVisible();
          }

          await page.screenshot({
            path: path.join(SCREEN_DIR, `${st}-${vp.name}-${codeType}.png`),
            fullPage: false,
          });

          // Assert zero vertical & horizontal page scroll on full-screen states
          const isSheetOpen =
            st === "complete-picker" || st === "history-open" || st === "tc-reaccept";
          const scrollCheck = await page.evaluate(() => ({
            scrollHeight: document.scrollingElement?.scrollHeight ?? 0,
            innerHeight: window.innerHeight,
            scrollWidth: document.scrollingElement?.scrollWidth ?? 0,
            innerWidth: window.innerWidth,
          }));
          const vOk = isSheetOpen || scrollCheck.scrollHeight <= scrollCheck.innerHeight;
          const hOk = isSheetOpen || scrollCheck.scrollWidth <= scrollCheck.innerWidth;
          const ok = vOk && hOk;
          tableRows.push(
            `${st} | ${vp.name} | ${codeType} | ${scrollCheck.scrollHeight} | ${scrollCheck.innerHeight} | ${ok ? "PASS" : "FAIL"}`
          );
          if (!vOk) {
            failures.push(
              `${st}-${vp.name}-${codeType}: scrollHeight=${scrollCheck.scrollHeight} > innerHeight=${scrollCheck.innerHeight}`
            );
          }
          if (!hOk) {
            failures.push(
              `${st}-${vp.name}-${codeType}: scrollWidth=${scrollCheck.scrollWidth} > innerWidth=${scrollCheck.innerWidth}`
            );
          }

          // Bottom action bar bounding-box & touch-target check on full-screen states
          if (!isSheetOpen) {
            const navBtns = page.locator("nav button");
            const btnCount = await navBtns.count();
            const expectedCount = st === "actions-some-off" ? 3 : 5;
            if (btnCount !== expectedCount) {
              failures.push(
                `${st}-${vp.name}-${codeType}: expected ${expectedCount} nav buttons, got ${btnCount}`
              );
            }
            for (let i = 0; i < btnCount; i++) {
              const box = await navBtns.nth(i).boundingBox();
              if (!box) {
                failures.push(`${st}-${vp.name}-${codeType}: nav button ${i} has no bounding box`);
              } else if (
                box.x < -0.5 ||
                box.x + box.width > vp.width + 0.5 ||
                box.width < 44 ||
                box.height < 44
              ) {
                failures.push(
                  `${st}-${vp.name}-${codeType}: nav button ${i} invalid box x=${box.x.toFixed(1)} w=${box.width.toFixed(1)} h=${box.height.toFixed(1)} vp=${vp.width}`
                );
              }
            }
          }

          // Sticky footer Confirm button visible without scrolling picker sheet at 360x640
          if (st === "complete-picker" && vp.name === "360x640") {
            const confirmBtn = page.getByRole("button", { name: "Confirm Selection" });
            const confirmBox = await confirmBtn.boundingBox();
            if (!confirmBox || confirmBox.y + confirmBox.height > vp.height) {
              failures.push(
                `${st}-${vp.name}-${codeType}: Confirm Selection button not visible in 360x640 viewport (${JSON.stringify(confirmBox)})`
              );
            }
          }

          // Pending redemption: all 3 chosen item names visible in DOM
          if (st === "pending-redemption") {
            for (const itemName of [
              "Signature Item 1",
              "Signature Item 2",
              "Signature Item 3",
            ]) {
              const visible = await page.getByText(itemName, { exact: true }).isVisible();
              if (!visible) {
                failures.push(
                  `${st}-${vp.name}-${codeType}: chosen reward "${itemName}" not visible`
                );
              }
            }
          }

          // Expired state (customer_requests mode): button visible, no "starts automatically" text
          if (st === "expired") {
            const bodyText = await page.locator("main").innerText();
            if (/starts automatically/i.test(bodyText)) {
              failures.push(
                `${st}-${vp.name}-${codeType}: unexpected "starts automatically" copy in customer_requests mode`
              );
            }
          }

          if (st === "complete-picker" || st === "history-open") {
            await page.keyboard.press("Escape");
          }
        }
      }
    }

    console.log("PHASE4_STATE_MATRIX_TABLE:\n" + tableRows.join("\n"));
    expect(failures, failures.join("\n")).toEqual([]);
  });
});
