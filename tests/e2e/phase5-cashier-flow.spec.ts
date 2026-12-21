import fs from "fs";
import path from "path";
import { expect, test } from "@playwright/test";

const SCREEN_DIR = path.join(process.cwd(), "test-results", "screens");

test.describe("Phase 5: Cashier PWA Flow & Responsive Overflow", () => {
  test("Customer registers -> Cashier logs in -> manual code -> 399.99 rejected -> 400 stamped -> second same-day blocked at 360x640 & 390x844", async ({
    page,
  }) => {
    fs.mkdirSync(SCREEN_DIR, { recursive: true });
    await page.setViewportSize({ width: 360, height: 640 });

    // 1. Register a customer and capture their memberCode
    await page.goto("/");
    const phone = `97${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.getByPlaceholder("Full name").fill("Cashier Flow Guest");
    await page.getByPlaceholder("10-digit mobile number").fill(phone);
    await page.getByPlaceholder("6 digits").fill("123456");
    await page.getByRole("checkbox").check();
    const tsWidget = page.locator(".cf-turnstile");
    if ((await tsWidget.count()) > 0) {
      await page
        .waitForFunction(
          () => {
            const el = document.querySelector<HTMLInputElement>(
              'input[name="cf-turnstile-response"]'
            );
            return Boolean(el && el.value.length > 5);
          },
          null,
          { timeout: 15_000 }
        )
        .catch(() => {});
    }
    await page.getByRole("button", { name: "Create My Stamp Card" }).click();
    await expect(page.getByText("0 / 12")).toBeVisible();

    const cardRes = await page.request.get("/api/customer/card");
    expect(cardRes.ok()).toBeTruthy();
    const cardJson = (await cardRes.json()) as {
      customer: { memberCode: string };
    };
    const memberCode = cardJson.customer.memberCode;

    // 2. Cashier Login screen at 360x640
    await page.goto("/cashier/login");
    await expect(page.getByRole("heading", { name: /Cashier Counter Login/i })).toBeVisible();
    const loginOverflow = await page.evaluate(() => ({
      scrollWidth: document.scrollingElement?.scrollWidth ?? 0,
      innerWidth: window.innerWidth,
    }));
    expect(loginOverflow.scrollWidth).toBeLessThanOrEqual(loginOverflow.innerWidth);
    await page.screenshot({ path: path.join(SCREEN_DIR, "cashier-login-360x640.png") });

    await page.getByPlaceholder("Enter username").fill("cashier1");
    await page.getByPlaceholder("Enter staff password").fill("CashierPass!123");
    await page.getByRole("button", { name: /Open Cashier Counter/i }).click();
    await page.waitForURL("**/cashier");
    await expect(page.getByRole("heading", { name: "Cashier Counter", exact: true })).toBeVisible();

    // 3. Manual code lookup at 360x640
    await page.getByPlaceholder(/Enter or scan member/i).fill(memberCode);
    await page.getByRole("button", { name: "Find", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Cashier Flow Guest" })).toBeVisible();

    const posOverflow360 = await page.evaluate(() => ({
      scrollWidth: document.scrollingElement?.scrollWidth ?? 0,
      innerWidth: window.innerWidth,
    }));
    expect(posOverflow360.scrollWidth).toBeLessThanOrEqual(posOverflow360.innerWidth);
    await page.screenshot({ path: path.join(SCREEN_DIR, "cashier-customer-360x640.png") });

    // 4. Below-minimum bill 399.99 rejected
    await page.getByPlaceholder(/Bill amount/i).fill("399.99");
    await page.getByRole("button", { name: "Add Stamp", exact: true }).last().click();
    await expect(page.getByRole("status")).toContainText(/400/);

    // 5. Valid bill 400.00 stamped
    await page.getByPlaceholder(/Bill amount/i).fill("400.00");
    await page.getByRole("button", { name: "Add Stamp", exact: true }).last().click();
    await expect(page.getByRole("status")).toContainText(/1\/12/);

    // 6. Lookup again at 390x844 -> second stamp same day blocked
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByPlaceholder(/Enter or scan member/i).fill(memberCode);
    await page.getByRole("button", { name: "Find", exact: true }).click();
    await expect(page.getByText(/Already stamped today/i)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add Stamp", exact: true }).last()
    ).toBeDisabled();

    const posOverflow390 = await page.evaluate(() => ({
      scrollWidth: document.scrollingElement?.scrollWidth ?? 0,
      innerWidth: window.innerWidth,
    }));
    expect(posOverflow390.scrollWidth).toBeLessThanOrEqual(posOverflow390.innerWidth);
    await page.screenshot({ path: path.join(SCREEN_DIR, "cashier-blocked-390x844.png") });
  });
});
