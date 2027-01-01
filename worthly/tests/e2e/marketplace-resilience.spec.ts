import { expect, test } from '@playwright/test'

test('shows marketplace loading skeletons while retailer searches are pending', async ({
  page,
}) => {
  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )

  for (const endpoint of ['ebay/search', 'amazon/search', 'marketplace/catalogue-search']) {
    await page.route(`**/api/${endpoint}?**`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200))
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [] }),
      })
    })
  }

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('wireless mouse')
  await page.getByRole('button', { name: /^search$/i }).click()

  await expect(page.getByRole('status', { name: 'Loading marketplace offers' })).toBeVisible()
  await expect(page.getByText('No products or offers matched this search.')).toBeVisible()
})

test('clears previous search offers while the next query is loading', async ({ page }) => {
  let ebayAttempts = 0

  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
  await page.route('**/api/ebay/search?**', async (route) => {
    ebayAttempts += 1
    if (ebayAttempts === 1) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              item_id: 'old-query-item',
              title: 'Old query headphones',
              price: 80,
              currency: 'CAD',
            },
          ],
        }),
      })
    }

    await new Promise((resolve) => setTimeout(resolve, 900))
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    })
  })
  await page.route('**/api/amazon/search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )
  await page.route('**/api/marketplace/catalogue-search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )

  await page.goto('/')
  const search = page.getByRole('textbox', { name: 'Search Worthly products' })
  await search.fill('headphones')
  await page.getByRole('button', { name: /^search$/i }).click()
  await expect(page.getByText('Old query headphones')).toBeVisible()

  await search.fill('keyboard')
  await page.getByRole('button', { name: /^search$/i }).click()

  await expect(page.getByRole('status', { name: 'Loading marketplace offers' })).toBeVisible()
  await expect(page.getByText('Old query headphones')).toHaveCount(0)
  await expect.poll(() => ebayAttempts).toBe(2)
})

test('retries unavailable sources and replaces broken product images', async ({ page }) => {
  let ebayAttempts = 0

  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
  await page.route('**/api/ebay/search?**', (route) => {
    ebayAttempts += 1
    if (ebayAttempts === 1) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'eBay is temporarily unavailable.' }),
      })
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            item_id: 'retry-listing',
            title: 'Headphones with an unavailable image',
            price: 99,
            currency: 'CAD',
            image_url: 'https://images.example.invalid/broken.jpg',
            item_url: 'https://www.ebay.ca/itm/retry-listing',
          },
        ],
      }),
    })
  })
  await page.route('**/api/amazon/search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )
  await page.route('**/api/marketplace/catalogue-search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('headphones')
  await page.getByRole('button', { name: /^search$/i }).click()

  await expect(page.getByText(/eBay Canada: eBay is temporarily unavailable\./)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry unavailable sources' })).toBeVisible()
  await page.getByRole('button', { name: 'Retry unavailable sources' }).click()

  await expect(page.getByText('Headphones with an unavailable image')).toBeVisible()
  await expect(
    page.getByRole('img', { name: 'Image unavailable for Headphones with an unavailable image' }),
  ).toBeVisible()
  expect(ebayAttempts).toBe(2)
})

test('keeps previously available retailer offers when retrying sources that still fail', async ({
  page,
}) => {
  let ebayAttempts = 0
  let amazonAttempts = 0
  let catalogueAttempts = 0

  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )

  await page.route('**/api/ebay/search?**', (route) => {
    ebayAttempts += 1
    if (ebayAttempts > 1) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'eBay is still unavailable.' }),
      })
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            item_id: 'retained-ebay',
            title: 'Previously available eBay headphones',
            price: 89,
            currency: 'CAD',
            item_url: 'https://www.ebay.ca/itm/retained-ebay',
          },
        ],
      }),
    })
  })

  await page.route('**/api/amazon/search?**', (route) => {
    amazonAttempts += 1
    if (amazonAttempts === 1) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Amazon is temporarily unavailable.' }),
      })
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    })
  })

  await page.route('**/api/marketplace/catalogue-search?**', (route) => {
    catalogueAttempts += 1
    if (catalogueAttempts > 1) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Catalogue is still unavailable.' }),
      })
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            id: 'retained-catalogue',
            product_id: 42,
            retailer: 'Best Buy',
            title: 'Previously available catalogue headphones',
            price: 95,
            currency: 'CAD',
            item_url: 'https://www.bestbuy.ca/en-ca/product/retained-catalogue',
          },
        ],
      }),
    })
  })

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('headphones')
  await page.getByRole('button', { name: /^search$/i }).click()

  await expect(page.getByText('Some retailers did not return results.')).toBeVisible()
  await expect(page.getByText('Previously available eBay headphones')).toBeVisible()
  await expect(page.getByText('Previously available catalogue headphones')).toBeVisible()

  await page.getByRole('button', { name: 'Retry unavailable sources' }).click()

  await expect(page.getByText(/eBay Canada: eBay is still unavailable\./)).toBeVisible()
  await expect(
    page.getByText(/Worthly stored offers: Catalogue is still unavailable\./),
  ).toBeVisible()
  await expect(page.getByText('Previously available eBay headphones')).toBeVisible()
  await expect(page.getByText('Previously available catalogue headphones')).toBeVisible()
  expect(ebayAttempts).toBe(2)
  expect(amazonAttempts).toBe(2)
  expect(catalogueAttempts).toBe(2)
})

test('compares up to three offers without hiding unknown shipping or converting currencies', async ({
  page,
}) => {
  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
  await page.route('**/api/ebay/search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            item_id: 'compare-one',
            title: 'Wireless mouse CAD',
            price: 50,
            currency: 'CAD',
            shipping_cost: 8,
            condition: 'New',
            seller: 'Seller One',
            item_url: 'https://www.ebay.ca/itm/compare-one',
          },
          {
            item_id: 'compare-two',
            title: 'Wireless mouse USD',
            price: 40,
            currency: 'USD',
            item_url: 'https://www.ebay.ca/itm/compare-two',
          },
          {
            item_id: 'compare-three',
            title: 'Wireless mouse used',
            price: 35,
            currency: 'CAD',
            condition: 'Used',
            item_url: 'https://www.ebay.ca/itm/compare-three',
          },
          {
            item_id: 'compare-four',
            title: 'Wireless mouse fourth',
            price: 60,
            currency: 'CAD',
            item_url: 'https://www.ebay.ca/itm/compare-four',
          },
        ],
      }),
    }),
  )
  await page.route('**/api/amazon/search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )
  await page.route('**/api/marketplace/catalogue-search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('wireless mouse')
  await page.getByRole('button', { name: /^search$/i }).click()

  await expect(page.getByText('Wireless mouse CAD')).toBeVisible()
  await page.getByRole('button', { name: 'Add to comparison: Wireless mouse CAD' }).click()
  await page.getByRole('button', { name: 'Add to comparison: Wireless mouse USD' }).click()
  await page.getByRole('button', { name: 'Add to comparison: Wireless mouse used' }).click()

  await expect(page.getByRole('heading', { name: 'Compare selected offers' })).toBeVisible()
  const knownShippingLabels = page.getByText('Item + known shipping', { exact: true })
  await expect(knownShippingLabels).toHaveCount(3)
  await expect(knownShippingLabels.first()).toBeVisible()
  await expect(page.getByText('Cannot calculate').first()).toBeVisible()
  const unknownDeliveredCostWarnings = page.getByText(
    'Final delivered cost is unknown. Taxes and checkout fees may also apply.',
    { exact: true },
  )
  await expect(unknownDeliveredCostWarnings).toHaveCount(2)
  await expect(unknownDeliveredCostWarnings.first()).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Add to comparison: Wireless mouse fourth' }),
  ).toBeDisabled()
  await expect(page.getByText('CAD', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('USD', { exact: true }).first()).toBeVisible()

  await page.getByRole('button', { name: 'Remove Wireless mouse USD from comparison' }).click()
  await expect(
    page.getByRole('button', { name: 'Add to comparison: Wireless mouse fourth' }),
  ).toBeEnabled()
})

test('sorts verified catalogue offers by freshness and clears comparisons for a new search', async ({
  page,
}) => {
  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
  await page.route('**/api/ebay/search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )
  await page.route('**/api/amazon/search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )
  await page.route('**/api/marketplace/catalogue-search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            id: 'older',
            retailer: 'Retailer A',
            title: 'Older verified headphones',
            price: 80,
            currency: 'CAD',
            source_updated_at: '2026-12-20T12:00:00.000Z',
          },
          {
            id: 'newer',
            retailer: 'Retailer B',
            title: 'Recently verified headphones',
            price: 90,
            currency: 'CAD',
            source_updated_at: '2026-12-26T12:00:00.000Z',
          },
        ],
      }),
    }),
  )

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('headphones')
  await page.getByRole('button', { name: /^search$/i }).click()
  await expect(page.getByText('Older verified headphones')).toBeVisible()
  await page.getByLabel('Sort retailer offers').click()
  await page.getByRole('option', { name: 'Recently listed / verified / recorded' }).click()
  const cards = page.locator('#marketplace-results article.group')
  await expect(cards.first()).toContainText('Recently verified headphones')
  await page
    .getByRole('button', { name: 'Add to comparison: Recently verified headphones' })
    .click()
  await expect(page.getByRole('heading', { name: 'Compare selected offers' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('keyboard')
  await page.getByRole('button', { name: /^search$/i }).click()
  await expect(page.getByRole('heading', { name: 'Compare selected offers' })).toHaveCount(0)
})

test('filters marketplace offers by condition and currency and clears filters', async ({
  page,
}) => {
  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
  await page.route('**/api/ebay/search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            item_id: 'filter-new-cad',
            title: 'New CAD headphones',
            price: 100,
            currency: 'CAD',
            condition: 'New',
            item_url: 'https://www.ebay.ca/itm/filter-new-cad',
          },
          {
            item_id: 'filter-used-cad',
            title: 'Used CAD headphones',
            price: 60,
            currency: 'CAD',
            condition: 'Used',
            item_url: 'https://www.ebay.ca/itm/filter-used-cad',
          },
          {
            item_id: 'filter-new-usd',
            title: 'New USD headphones',
            price: 75,
            currency: 'USD',
            condition: 'New',
            item_url: 'https://www.ebay.ca/itm/filter-new-usd',
          },
        ],
      }),
    }),
  )
  await page.route('**/api/amazon/search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )
  await page.route('**/api/marketplace/catalogue-search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('headphones')
  await page.getByRole('button', { name: /^search$/i }).click()

  const cards = page.locator('#marketplace-results article.group')
  await expect(cards).toHaveCount(3)
  await page.getByLabel('Condition').click()
  await page.getByRole('option', { name: 'Used', exact: true }).click()
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Used CAD headphones')

  await page.getByLabel('Currency').click()
  await page.getByRole('option', { name: 'USD', exact: true }).click()
  await expect(cards).toHaveCount(0)
  await expect(page.getByText('No offers match the selected filters.')).toBeVisible()

  await page.locator('#marketplace-results').getByRole('button', { name: 'Clear filters' }).click()
  await expect(cards).toHaveCount(3)

  await page.getByLabel('Condition').click()
  await page.getByRole('option', { name: 'New', exact: true }).click()
  await page.getByLabel('Currency').click()
  await page.getByRole('option', { name: 'USD', exact: true }).click()
  await expect(cards).toHaveCount(1)

  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('keyboard')
  await page.getByRole('button', { name: /^search$/i }).click()
  await expect(cards).toHaveCount(3)
  await expect(page.getByLabel('Condition')).toContainText('all')
  await expect(page.getByLabel('Currency')).toContainText('all')
})

test('clears condition filters when refreshed offers no longer contain that condition', async ({
  page,
}) => {
  let ebayAttempts = 0
  let amazonAttempts = 0

  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
  await page.route('**/api/ebay/search?**', (route) => {
    ebayAttempts += 1
    const item =
      ebayAttempts === 1
        ? {
            item_id: 'used-headphones',
            title: 'Used headphones',
            condition: 'Used',
            price: 50,
            currency: 'CAD',
          }
        : {
            item_id: 'new-headphones',
            title: 'New headphones',
            condition: 'New',
            price: 80,
            currency: 'CAD',
          }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [item] }),
    })
  })
  await page.route('**/api/amazon/search?**', (route) => {
    amazonAttempts += 1
    if (amazonAttempts === 1) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Amazon is temporarily unavailable.' }),
      })
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    })
  })
  await page.route('**/api/marketplace/catalogue-search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('headphones')
  await page.getByRole('button', { name: /^search$/i }).click()

  const cards = page.locator('#marketplace-results article.group')
  await expect(cards).toHaveCount(1)
  await page.getByLabel('Condition').click()
  await page.getByRole('option', { name: 'Used', exact: true }).click()
  await expect(cards).toContainText('Used headphones')

  await page.getByRole('button', { name: 'Retry unavailable sources' }).click()
  await expect(cards).toContainText('New headphones')
  await expect(page.getByLabel('Condition')).toContainText('all')
  await expect(cards).toHaveCount(1)
  expect(ebayAttempts).toBe(2)
})

test('changes marketplace sorting without repeating retailer searches', async ({ page }) => {
  const requests = { ebay: 0, amazon: 0, catalogue: 0 }

  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
  await page.route('**/api/ebay/search?**', (route) => {
    requests.ebay += 1
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            item_id: 'sort-expensive',
            title: 'Expensive headphones',
            price: 120,
            currency: 'CAD',
            item_creation_date: '2026-12-20T10:00:00.000Z',
          },
          {
            item_id: 'sort-cheap',
            title: 'Affordable headphones',
            price: 60,
            currency: 'CAD',
            item_creation_date: '2026-12-26T10:00:00.000Z',
          },
        ],
      }),
    })
  })
  await page.route('**/api/amazon/search?**', (route) => {
    requests.amazon += 1
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    })
  })
  await page.route('**/api/marketplace/catalogue-search?**', (route) => {
    requests.catalogue += 1
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    })
  })

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('headphones')
  await page.getByRole('button', { name: /^search$/i }).click()

  await expect(page.getByText('Expensive headphones')).toBeVisible()
  await expect(page.getByText('Affordable headphones')).toBeVisible()
  expect(requests).toEqual({ ebay: 1, amazon: 1, catalogue: 1 })

  const sortControl = page.locator('#marketplace-sort')
  await sortControl.click()
  await page.getByRole('option', { name: 'Price: low to high' }).click()
  await expect(page.locator('#marketplace-results article').first()).toContainText(
    'Affordable headphones',
  )

  await sortControl.click()
  await page.getByRole('option', { name: 'Recently listed / verified / recorded' }).click()
  await expect(page.locator('#marketplace-results article').first()).toContainText(
    'Affordable headphones',
  )
  await sortControl.click()
  await page.getByRole('option', { name: 'Retailer: A to Z' }).click()

  expect(requests).toEqual({ ebay: 1, amazon: 1, catalogue: 1 })
})

test('shows catalogue products and live retailer listings in one unified search result', async ({
  page,
}) => {
  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
  await page.route('**/api/products?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: 42,
          name: 'Wireless Mouse Pro',
          brand: 'Worthly Test',
          category: 'Accessories',
          description: 'Test catalogue product',
          model_number: 'WM-PRO',
          image_url: null,
        },
      ]),
    }),
  )
  await page.route('**/api/ebay/search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            item_id: 'unified-live-mouse',
            title: 'Wireless Mouse Pro listing',
            price: 49.99,
            currency: 'CAD',
            item_url: 'https://www.ebay.ca/itm/unified-live-mouse',
          },
        ],
      }),
    }),
  )
  await page.route('**/api/amazon/search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )
  await page.route('**/api/marketplace/catalogue-search?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    }),
  )

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('wireless mouse')
  await page.getByRole('button', { name: /^search$/i }).click()

  await expect(
    page.getByRole('heading', { name: 'Search results for “wireless mouse”' }),
  ).toBeVisible()
  const unifiedGrid = page.getByTestId('marketplace-results-grid')
  await expect(unifiedGrid).toBeVisible()
  await expect(unifiedGrid.locator(':scope > *')).toHaveCount(2)
  await expect(
    unifiedGrid.getByRole('heading', { name: 'Wireless Mouse Pro', exact: true }),
  ).toBeVisible()
  await expect(unifiedGrid.getByText('Wireless Mouse Pro listing')).toBeVisible()
  await expect(
    unifiedGrid.getByRole('button', { name: 'Save Wireless Mouse Pro to watchlist' }),
  ).toBeVisible()
  await expect(
    unifiedGrid.getByRole('button', { name: 'Compare Wireless Mouse Pro' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Retailer listings' })).toHaveCount(0)
  await expect(page.locator('section[aria-labelledby="worthly-product-results"]')).toHaveCount(0)
})
