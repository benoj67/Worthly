import { expect, test } from "@playwright/test";

test("shows marketplace loading skeletons while retailer searches are pending", async ({ page }) => {
  await page.route("https://worthly-api.onrender.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );

  for (const endpoint of ["ebay/search", "amazon/search", "marketplace/catalogue-search"]) {
    await page.route(`**/api/${endpoint}?**`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      });
    });
  }

  await page.goto("/");
  await page.getByRole("textbox", { name: "Search Worthly products" }).fill("wireless mouse");
  await page.getByRole("button", { name: /^search$/i }).click();

  await expect(page.getByRole("status", { name: "Loading marketplace offers" })).toBeVisible();
  await expect(page.getByText("No offers matched this search.")).toBeVisible();
});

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


test("keeps previously available retailer offers when retrying sources that still fail", async ({ page }) => {
  let ebayAttempts = 0;
  let amazonAttempts = 0;
  let catalogueAttempts = 0;

  await page.route("https://worthly-api.onrender.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );

  await page.route("**/api/ebay/search?**", (route) => {
    ebayAttempts += 1;
    if (ebayAttempts > 1) {
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "eBay is still unavailable." }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            item_id: "retained-ebay",
            title: "Previously available eBay headphones",
            price: 89,
            currency: "CAD",
            item_url: "https://www.ebay.ca/itm/retained-ebay",
          },
        ],
      }),
    });
  });

  await page.route("**/api/amazon/search?**", (route) => {
    amazonAttempts += 1;
    if (amazonAttempts === 1) {
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Amazon is temporarily unavailable." }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    });
  });

  await page.route("**/api/marketplace/catalogue-search?**", (route) => {
    catalogueAttempts += 1;
    if (catalogueAttempts > 1) {
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Catalogue is still unavailable." }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            id: "retained-catalogue",
            product_id: 42,
            retailer: "Best Buy",
            title: "Previously available catalogue headphones",
            price: 95,
            currency: "CAD",
            item_url: "https://www.bestbuy.ca/en-ca/product/retained-catalogue",
          },
        ],
      }),
    });
  });

  await page.goto("/");
  await page.getByRole("textbox", { name: "Search Worthly products" }).fill("headphones");
  await page.getByRole("button", { name: /^search$/i }).click();

  await expect(page.getByText("Some retailers did not return results.")).toBeVisible();
  await expect(page.getByText("Previously available eBay headphones")).toBeVisible();
  await expect(page.getByText("Previously available catalogue headphones")).toBeVisible();

  await page.getByRole("button", { name: "Retry unavailable sources" }).click();

  await expect(page.getByText(/eBay Canada: eBay is still unavailable\./)).toBeVisible();
  await expect(page.getByText(/Worthly catalogue: Catalogue is still unavailable\./)).toBeVisible();
  await expect(page.getByText("Previously available eBay headphones")).toBeVisible();
  await expect(page.getByText("Previously available catalogue headphones")).toBeVisible();
  expect(ebayAttempts).toBe(2);
  expect(amazonAttempts).toBe(2);
  expect(catalogueAttempts).toBe(2);
});
