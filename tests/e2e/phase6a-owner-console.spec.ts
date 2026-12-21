import fs from "fs";
import path from "path";
import { expect, test } from "@playwright/test";

const SCREEN_DIR = path.join(process.cwd(), "test-results", "screens");

test.describe("Phase 6a: Owner Console, Customers & Stamp Management", () => {
  test("Owner login says Owner, shows setup checklist, manages customers & stamps with preview at 1280x800, 768x1024, 390x844", async ({
    page,
  }) => {
    fs.mkdirSync(SCREEN_DIR, { recursive: true });
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.goto("/admin/login");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Owner Sign In" })).toBeVisible();
    await page.screenshot({ path: path.join(SCREEN_DIR, "owner-login-1280x800.png") });

    await page.getByPlaceholder("owner@example.com").fill("owner@example.com");
    await page.locator('input[type="password"]').fill("AdminPass!1234");
    await page.getByRole("button", { name: /Sign In to Owner Console/i }).click();
    await page.waitForURL(/\/admin(\/settings)?$/);
    if (page.url().endsWith("/admin/settings")) {
      await page.goto("/admin");
    }
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    await expect(
      page.getByText("Replace sample rewards and brand details")
    ).toBeVisible();
    await page.screenshot({ path: path.join(SCREEN_DIR, "owner-dashboard-1280x800.png") });

    // Customers screen: add customer, search by mobile, open profile, preview previous -> new
    await page.goto("/admin/customers");
    await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();

    const phone = `98${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.getByPlaceholder("Full name").fill("Owner Flow Member");
    await page.getByPlaceholder("Mobile").fill(phone);
    await page.getByPlaceholder("PIN").fill("123456");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Customer added.")).toBeVisible();

    // Search by mobile
    await page.getByPlaceholder(/Search name, phone/i).fill(phone.slice(-6));
    await expect(page.getByRole("cell", { name: "Owner Flow Member" })).toBeVisible();

    // Open profile & preview stamp adjustment 0 -> 3
    await page.getByRole("button", { name: /Profile & Stamps/i }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByPlaceholder("Amount").fill("3");
    await expect(page.getByText(/Preview: 0 → 3/i)).toBeVisible();
    await page.getByPlaceholder(/Mandatory reason/i).fill("Paper card carryover");
    await page.getByRole("button", { name: "Confirm Adjustment" }).click();
    await expect(page.getByText(/Balance adjusted/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREEN_DIR, "owner-profile-1280x800.png") });
    await page.getByRole("button", { name: "Close profile" }).click();

    // Tablet 768x1024 overflow check
    await page.setViewportSize({ width: 768, height: 1024 });
    const tabOverflow = await page.evaluate(() => ({
      scrollWidth: document.scrollingElement?.scrollWidth ?? 0,
      innerWidth: window.innerWidth,
    }));
    expect(tabOverflow.scrollWidth).toBeLessThanOrEqual(tabOverflow.innerWidth);
    await page.screenshot({ path: path.join(SCREEN_DIR, "owner-customers-768x1024.png") });

    // Mobile 390x844 overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    const mobOverflow = await page.evaluate(() => ({
      scrollWidth: document.scrollingElement?.scrollWidth ?? 0,
      innerWidth: window.innerWidth,
    }));
    expect(mobOverflow.scrollWidth).toBeLessThanOrEqual(mobOverflow.innerWidth);
    await page.screenshot({ path: path.join(SCREEN_DIR, "owner-customers-390x844.png") });
  });
});
