import fs from "fs";
import path from "path";
import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR = path.join(process.cwd(), "test-results");

test.describe("Phase 4: Single-Screen Customer Card & Zero-Scroll Viewports (welcomeStamp default = 0 / 12)", () => {
  for (const vp of [
    { name: "360x640", width: 360, height: 640 },
    { name: "375x667", width: 375, height: 667 },
    { name: "390x844", width: 390, height: 844 },
  ]) {
    test(`Customer registration (0 / 12, long name, 5 bottom-sheet actions) fits ${vp.name} with zero vertical scroll`, async ({
      page,
    }) => {
      if (!fs.existsSync(SCREENSHOT_DIR)) {
        fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
      }
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/");

      // Long 40-character customer name to stress header truncation / layout
      const uniquePhone = `97${Math.floor(10000000 + Math.random() * 89999999)}`;
      await page
        .getByPlaceholder("Full name")
        .fill("Aarav Krishnan Subramanian Venkateshwar");
      await page.getByPlaceholder("10-digit mobile number").fill(uniquePhone);
      await page.getByPlaceholder("6 digits").fill("123456");
      await page.getByRole("checkbox").check();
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

      // SRS v2 default: welcomeStampEnabled = false -> starts at 0 / 12
      await expect(page.getByText("0 / 12")).toBeVisible();
      await expect(
        page.getByRole("img", { name: /Code 128 barcode/i })
      ).toBeVisible();
      await page.waitForLoadState("networkidle");

      // Zero vertical scroll without overflow:hidden clipping
      const scrollCheck = await page.evaluate(() => ({
        scrollHeight: document.scrollingElement?.scrollHeight ?? 0,
        innerHeight: window.innerHeight,
      }));
      expect(scrollCheck.scrollHeight).toBeLessThanOrEqual(scrollCheck.innerHeight);

      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `card-${vp.name}.png`),
        fullPage: false,
      });

      // Verify all 5 bottom-sheet actions exist & meet >=44px touch target height
      for (const label of ["Rewards", "Menu", "Swiggy", "Review", "Terms"]) {
        const btn = page.getByRole("button", { name: label, exact: true });
        await expect(btn).toBeVisible();
        const box = await btn.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }

      // Open Rewards, Menu, Swiggy, Review, Terms sheets cleanly
      await page.getByRole("button", { name: "Rewards", exact: true }).click();
      await expect(page.getByRole("dialog", { name: /Reward Options/i })).toBeVisible();
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await expect(page.getByRole("dialog", { name: /Cafe Menu/i })).toBeVisible();
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "Terms", exact: true }).click();
      await expect(page.getByRole("dialog", { name: /Terms & Conditions/i })).toBeVisible();
    });
  }
});
