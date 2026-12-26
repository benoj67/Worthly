import { expect, test } from "@playwright/test";

test("retries unavailable sources and replaces broken product images", async ({ page }) => {
  let ebayAttempts = 0;

  await page.route("https://worthly-api.onrender.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  await page.route("**/api/ebay/search?**", (route) => {
    ebayAttempts += 1;
    if (ebayAttempts === 1) {
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "eBay is temporarily unavailable." }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            item_id: "retry-listing",
            title: "Headphones with an unavailable image",
            price: 99,
            currency: "CAD",
            image_url: "https://images.example.invalid/broken.jpg",
            item_url: "https://www.ebay.ca/itm/retry-listing",
          },
        ],
      }),
    });
  });
  await page.route("**/api/amazon/search?**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    }),
  );
  await page.route("**/api/marketplace/catalogue-search?**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    }),
  );

  await page.goto("/");
  await page.getByRole("textbox", { name: "Search Worthly products" }).fill("headphones");
  await page.getByRole("button", { name: /^search$/i }).click();

  await expect(page.getByText(/eBay Canada: eBay is temporarily unavailable\./)).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry unavailable sources" })).toBeVisible();
  await page.getByRole("button", { name: "Retry unavailable sources" }).click();

  await expect(page.getByText("Headphones with an unavailable image")).toBeVisible();
  await expect(page.getByRole("img", { name: "Image unavailable for Headphones with an unavailable image" })).toBeVisible();
  expect(ebayAttempts).toBe(2);
});
