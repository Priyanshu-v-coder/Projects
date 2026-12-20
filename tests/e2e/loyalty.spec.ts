import fs from "fs";
import path from "path";
import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR = path.join(process.cwd(), "test-results");

test.describe("Mobile Single-Screen Loyalty Card & Full Multi-Role E2E Flow", () => {
  test("Single-screen 12-stamp card fits 375x667 with zero vertical scroll", async ({
    page,
  }) => {
    if (!fs.existsSync(SCREENSHOT_DIR)) {
      fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    }
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/");

    const uniquePhone = `97${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.getByPlaceholder("Full name").fill("Guest 375");
    await page.getByPlaceholder("10-digit mobile number").fill(uniquePhone);
    await page.getByPlaceholder("6 digits").fill("123456");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create My Stamp Card" }).click();

    await expect(page.getByText("1 / 12")).toBeVisible();
    await expect(page.getByRole("img", { name: /Code 128 barcode/i })).toBeVisible();
    await page.waitForLoadState("networkidle");

    const scrollCheck = await page.evaluate(() => ({
      scrollHeight: document.scrollingElement?.scrollHeight ?? 0,
      innerHeight: window.innerHeight,
    }));
    expect(scrollCheck.scrollHeight).toBeLessThanOrEqual(scrollCheck.innerHeight);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "card-375x667.png"),
      fullPage: false,
    });

    await page.getByRole("button", { name: "Rewards" }).click();
    await expect(page.getByRole("dialog", { name: /10 Reward Options/i })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Terms" }).click();
    await expect(page.getByRole("dialog", { name: /Terms & Conditions/i })).toBeVisible();
  });

  for (const vp of [
    { name: "360x640", width: 360, height: 640 },
    { name: "390x844", width: 390, height: 844 },
  ]) {
    test(`Full E2E flow (${vp.name}): register -> stamp -> same-day block -> 12/12 -> pick 3 of 10 -> Give -> reset 0 -> block 11th reward`, async ({
      browser,
      baseURL,
    }) => {
      if (!fs.existsSync(SCREENSHOT_DIR)) {
        fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
      }
      const origin = baseURL || "http://127.0.0.1:3025";

      const adminCtx = await browser.newContext({
        baseURL: origin,
        viewport: { width: 1280, height: 800 },
      });
      const cashierCtx = await browser.newContext({
        baseURL: origin,
        viewport: { width: vp.width, height: vp.height },
      });
      const customerCtx = await browser.newContext({
        baseURL: origin,
        viewport: { width: vp.width, height: vp.height },
      });

      const adminPage = await adminCtx.newPage();
      const cashierPage = await cashierCtx.newPage();
      const customerPage = await customerCtx.newPage();

      try {
        // 1. Admin login & fetch active table token
        await adminPage.goto("/admin/login");
        await adminPage.getByPlaceholder("owner@example.com").fill("owner@example.com");
        await adminPage.locator('input[type="password"]').fill("AdminPass!1234");
        await adminPage.getByRole("button", { name: "Sign In to Admin" }).click();
        await adminPage.waitForURL(/\/admin(\/settings)?$/, { timeout: 20_000 });

        const staffRes = await adminPage.request.get("/api/admin/staff");
        expect(staffRes.ok()).toBeTruthy();
        const staffData = (await staffRes.json()) as {
          tables: Array<{ id: string; token: string; isActive: boolean }>;
        };
        const activeTable = staffData.tables.find((t) => t.isActive);
        expect(activeTable?.token).toBeTruthy();

        // 2. Customer opens /t/<tableToken>, registers, accepts T&C, verifies single-screen 1/12
        const uniquePhone = `98${Math.floor(10000000 + Math.random() * 89999999)}`;
        await customerPage.goto(`/t/${activeTable!.token}`);
        await customerPage.getByPlaceholder("Full name").fill(`Guest ${vp.name}`);
        await customerPage.getByPlaceholder("10-digit mobile number").fill(uniquePhone);
        await customerPage.getByPlaceholder("6 digits").fill("123456");
        await customerPage.getByRole("checkbox").check();
        await customerPage.getByRole("button", { name: "Create My Stamp Card" }).click();

        await expect(customerPage.getByText("1 / 12")).toBeVisible();
        await expect(
          customerPage.getByRole("img", { name: /Code 128 barcode/i })
        ).toBeVisible();
        await customerPage.waitForLoadState("networkidle");

        const scrollCheck = await customerPage.evaluate(() => ({
          scrollHeight: document.scrollingElement?.scrollHeight ?? 0,
          innerHeight: window.innerHeight,
        }));
        expect(scrollCheck.scrollHeight).toBeLessThanOrEqual(scrollCheck.innerHeight);

        await customerPage.screenshot({
          path: path.join(SCREENSHOT_DIR, `card-${vp.name}.png`),
          fullPage: false,
        });

        // 3. Cashier logs in, stamps by phone search, verifies second same-day stamp is blocked
        await cashierPage.goto("/cashier/login");
        await cashierPage.getByPlaceholder("cashier1").fill("cashier1");
        await cashierPage.getByPlaceholder("Enter staff password").fill("CashierPass!123");
        await cashierPage.getByRole("button", { name: "Open Cashier Counter" }).click();
        await cashierPage.waitForURL(/\/cashier$/, { timeout: 20_000 });

        const searchInput = cashierPage.getByPlaceholder(
          "Scan USB barcode or search phone / last 4 / name"
        );
        await searchInput.fill(uniquePhone);
        await cashierPage.getByRole("button", { name: "Find" }).click();
        await expect(cashierPage.getByText("1 / 12")).toBeVisible();

        const addStampBtn = cashierPage
          .locator("section")
          .getByRole("button", { name: "Add Stamp", exact: true });
        await addStampBtn.click();
        await expect(cashierPage.getByText(/Stamp added!/i)).toBeVisible();

        // Second stamp same day must be blocked
        await searchInput.fill(uniquePhone);
        await cashierPage.getByRole("button", { name: "Find" }).click();
        await expect(cashierPage.getByText(/Already stamped today/i)).toBeVisible();
        await expect(addStampBtn).toBeDisabled();

        // 4. Admin adjusts stamps +10 to reach 12/12
        await adminPage.goto("/admin/customers");
        await adminPage
          .getByPlaceholder("Search name, phone, or member code...")
          .fill(uniquePhone);
        const customerRow = adminPage.locator("tr", { hasText: uniquePhone });
        await expect(customerRow).toBeVisible();

        let dialogStep = 0;
        adminPage.on("dialog", async (dialog) => {
          dialogStep += 1;
          if (dialogStep === 1) {
            await dialog.accept("10");
          } else {
            await dialog.accept("E2E completion to 12");
          }
        });
        await customerRow.getByRole("button", { name: "Adjust ±" }).click();
        await expect(customerRow.getByText("12 / 12")).toBeVisible();

        // 5. Customer reloads card, picks 3 of 10 rewards, confirms
        await customerPage.reload();
        await customerPage.waitForLoadState("networkidle");
        await expect(customerPage.getByText("12 / 12")).toBeVisible();
        await customerPage.getByRole("button", { name: /Choose your 3 rewards/i }).click();

        const pickDialog = customerPage.getByRole("dialog", {
          name: /Choose 3 Rewards/i,
        });
        await expect(pickDialog).toBeVisible();
        const optionButtons = pickDialog.locator("div.space-y-2 button");
        await expect(optionButtons).toHaveCount(10);
        await optionButtons.nth(0).click();
        await optionButtons.nth(1).click();
        await optionButtons.nth(2).click();
        await pickDialog.getByRole("button", { name: "Confirm Selection" }).click();

        await expect(customerPage.getByText(/Awaiting cashier/i)).toBeVisible();

        // 6. Cashier reloads to fetch pending redemptions, opens Redemptions tab and clicks Give Reward -> card resets to 0
        await cashierPage.reload();
        await cashierPage.waitForLoadState("networkidle");
        await cashierPage.getByRole("button", { name: /Redemptions/i }).click();
        const pendingCard = cashierPage
          .locator("div.rounded-2xl", { hasText: `Guest ${vp.name}` })
          .first();
        await pendingCard.getByRole("button", { name: "Give Reward" }).click();
        await expect(cashierPage.getByText(/Reward given! Card reset to 0\/12/i)).toBeVisible();

        await customerPage.reload();
        await expect(customerPage.getByText("0 / 12")).toBeVisible();

        // 7. Admin cannot activate an 11th reward item
        await adminPage.goto("/admin/rewards");
        await expect(adminPage.getByText(/10 \/ 10 active/i)).toBeVisible();
        const extraName = `Extra Reward ${vp.name}`;
        await adminPage.getByPlaceholder("Item name (e.g. Ginger Chai)").fill(extraName);
        await adminPage.getByRole("button", { name: "Add" }).click();

        const extraRow = adminPage
          .locator("div.rounded-2xl", { hasText: extraName })
          .filter({ has: adminPage.getByRole("button", { name: "Hidden" }) })
          .first();
        await expect(extraRow).toBeVisible();
        await extraRow.getByRole("button", { name: "Hidden" }).first().click();

        await expect(
          adminPage.getByText(/Maximum 10 active reward items allowed/i)
        ).toBeVisible();
        await expect(adminPage.getByText(/10 \/ 10 active/i)).toBeVisible();

        // Clean up the temporary extra item and verify it disappears
        await adminPage.getByRole("button", { name: `Archive ${extraName}` }).first().click();
        await expect(
          adminPage.getByRole("button", { name: `Archive ${extraName}` })
        ).toHaveCount(0);
      } finally {
        await Promise.all([
          adminCtx.close(),
          cashierCtx.close(),
          customerCtx.close(),
        ]);
      }
    });
  }
});
