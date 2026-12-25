import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  // Keep browser tests deterministic and independent of live retailer/API uptime.
  await page.route("https://worthly-api.onrender.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  await page.route("https://automate-frontend.linksynergy.com/**", (route) =>
    route.abort(),
  );
  await page.route("https://automate.linksynergy.com/**", (route) =>
    route.abort(),
  );
});

test.describe("Worthly storefront", () => {
  test("renders the homepage and product search without browser runtime errors", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/");
    await expect(page).toHaveTitle(/worthly/i);
    await expect(
      page.getByRole("heading", {
        name: /know the price\. know the value\. buy smarter\./i,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Search Worthly products" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^search$/i })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("persists the selected theme after a desktop reload", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");

    const themeToggle = page
      .locator('button[aria-label^="Switch to"]:visible')
      .first();
    await expect(themeToggle).toBeVisible();
    const nextTheme =
      (await themeToggle.getAttribute("aria-label")) === "Switch to light mode"
        ? "light"
        : "dark";

    await themeToggle.click();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("worthly-theme")))
      .toBe(nextTheme);
    await expect(page.locator("html")).toHaveClass(
      nextTheme === "dark" ? /dark/ : /^(?!.*dark)/,
    );

    await page.reload();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("worthly-theme")))
      .toBe(nextTheme);
    await expect(page.locator("html")).toHaveClass(
      nextTheme === "dark" ? /dark/ : /^(?!.*dark)/,
    );
  });

  test("keeps search and navigation usable on a mobile viewport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const search = page.getByRole("textbox", {
      name: "Search Worthly products",
    });
    await expect(search).toBeVisible();
    await search.fill("wireless headphones");
    await expect(search).toHaveValue("wireless headphones");
    await expect(page.getByRole("button", { name: /^search$/i })).toBeVisible();

    const menuButton = page.getByRole("button", {
      name: "Open navigation menu",
    });
    await expect(menuButton).toBeVisible();
    await menuButton.click();
    await expect(
      page.getByRole("navigation", { name: "Mobile navigation" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Close navigation menu" }),
    ).toBeVisible();
  });

  test("persists the theme from the mobile header", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const themeToggle = page
      .locator('button[aria-label^="Switch to"]:visible')
      .first();
    await expect(themeToggle).toBeVisible();
    const nextTheme =
      (await themeToggle.getAttribute("aria-label")) === "Switch to light mode"
        ? "light"
        : "dark";

    await themeToggle.click();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("worthly-theme")))
      .toBe(nextTheme);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(
      nextTheme === "dark" ? /dark/ : /^(?!.*dark)/,
    );
  });

  test("does not introduce horizontal overflow on common mobile widths", async ({
    page,
  }) => {
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
      }));
      expect(
        dimensions.content,
        `horizontal overflow at ${width}px`,
      ).toBeLessThanOrEqual(dimensions.viewport);
    }
  });

  test("has no critical or serious WCAG accessibility violations", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");

    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();

    const highImpactViolations = accessibility.violations.filter(
      (violation) =>
        violation.impact === "critical" || violation.impact === "serious",
    );
    expect(highImpactViolations).toEqual([]);
  });
});
