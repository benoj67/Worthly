import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  // Keep browser tests deterministic and independent of live retailer/API uptime.
  await page.route('https://worthly-api.onrender.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
  )
  await page.route('https://automate-frontend.linksynergy.com/**', (route) => route.abort())
  await page.route('https://automate.linksynergy.com/**', (route) => route.abort())
})

test.describe('Worthly storefront', () => {
  test('renders the homepage and product search without browser runtime errors', async ({
    page,
  }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))

    await page.goto('/')
    await expect(page).toHaveTitle(/worthly/i)
    await expect(
      page.getByRole('heading', {
        name: /know the price\. know the value\. buy smarter\./i,
      }),
    ).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Search Worthly products' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^search$/i })).toBeVisible()
    expect(pageErrors).toEqual([])
  })

  test('shows product discovery in one marketplace before a search', async ({ page }) => {
    await page.route('**/api/products?**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: 42,
            name: 'Example wireless headphones',
            brand: 'Example Audio',
            category: 'Electronics',
            description: 'Over-ear wireless headphones.',
            model_number: 'EA-42',
            image_url: null,
          },
        ]),
      }),
    )
    await page.route('**/api/categories', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(['Electronics']),
      }),
    )

    await page.goto('/')

    await expect(page.getByRole('heading', { name: 'Explore products and offers' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Example wireless headphones' })).toBeVisible()
    await expect(page.getByLabel('Category')).toBeVisible()
    await expect(page.getByLabel('Sort products')).toBeVisible()
    await expect(page.locator('#catalogue-browser')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Marketplace' }).first()).toBeVisible()
  })

  test('persists the selected theme after a desktop reload', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/')

    const themeToggle = page.locator('button[aria-label^="Switch to"]:visible').first()
    await expect(themeToggle).toBeVisible()
    const nextTheme =
      (await themeToggle.getAttribute('aria-label')) === 'Switch to light mode' ? 'light' : 'dark'

    await themeToggle.click()
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('worthly-theme')))
      .toBe(nextTheme)
    await expect(page.locator('html')).toHaveClass(nextTheme === 'dark' ? /dark/ : /^(?!.*dark)/)

    await page.reload()
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('worthly-theme')))
      .toBe(nextTheme)
    await expect(page.locator('html')).toHaveClass(nextTheme === 'dark' ? /dark/ : /^(?!.*dark)/)
  })

  test('keeps search and navigation usable on a mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')

    const search = page.getByRole('textbox', {
      name: 'Search Worthly products',
    })
    await expect(search).toBeVisible()
    await search.fill('wireless headphones')
    await expect(search).toHaveValue('wireless headphones')
    await expect(page.getByRole('button', { name: /^search$/i })).toBeVisible()

    const menuButton = page.getByRole('button', {
      name: 'Open navigation menu',
    })
    await expect(menuButton).toBeVisible()
    await menuButton.click()
    await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Close navigation menu' })).toBeVisible()
  })

  test('persists the theme from the mobile header', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')

    const themeToggle = page.locator('button[aria-label^="Switch to"]:visible').first()
    await expect(themeToggle).toBeVisible()
    const nextTheme =
      (await themeToggle.getAttribute('aria-label')) === 'Switch to light mode' ? 'light' : 'dark'

    await themeToggle.click()
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('worthly-theme')))
      .toBe(nextTheme)
    await page.reload()
    await expect(page.locator('html')).toHaveClass(nextTheme === 'dark' ? /dark/ : /^(?!.*dark)/)
  })

  test('does not introduce horizontal overflow on common mobile widths', async ({ page }) => {
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto('/')
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
      }))
      expect(dimensions.content, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(
        dimensions.viewport,
      )
    }
  })

  test('has no critical or serious WCAG accessibility violations', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/')

    const accessibility = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()

    const highImpactViolations = accessibility.violations.filter(
      (violation) => violation.impact === 'critical' || violation.impact === 'serious',
    )
    expect(highImpactViolations).toEqual([])
  })

  test('combines eBay and catalogue offers while reporting an unavailable retailer', async ({
    page,
  }) => {
    await page.route('**/api/ebay/search?**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              item_id: 'ebay-1',
              title: 'Wireless headphones - eBay',
              price: 89.99,
              currency: 'CAD',
              item_url: 'https://www.ebay.ca/itm/ebay-1',
              condition: 'New',
            },
          ],
        }),
      }),
    )
    await page.route('**/api/amazon/search?**', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          detail: 'Amazon catalogue access is unavailable.',
        }),
      }),
    )
    await page.route('**/api/marketplace/catalogue-search?**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: 'catalogue-1',
              retailer: 'Retailer One',
              title: 'Wireless headphones - retailer',
              price: 79.99,
              currency: 'CAD',
              item_url: 'https://retailer.example/products/headphones',
              source: 'Retailer feed',
              recorded_at: '2026-12-20T12:00:00Z',
            },
          ],
        }),
      }),
    )

    await page.goto('/')
    await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('wireless headphones')
    await page.getByRole('button', { name: /^search$/i }).click()

    await expect(
      page.getByRole('heading', {
        name: /Search results for “wireless headphones”/i,
      }),
    ).toBeVisible()
    const heroSection = page.locator('main > section').first()
    const searchForm = heroSection.locator('form')
    const marketplaceResults = heroSection.locator('#marketplace-results')
    const categories = page.locator('main > section').nth(1)
    const searchPosition = await searchForm.boundingBox()
    const resultsPosition = await marketplaceResults.boundingBox()
    const categoriesPosition = await categories.boundingBox()
    expect(searchPosition).not.toBeNull()
    expect(resultsPosition).not.toBeNull()
    expect(categoriesPosition).not.toBeNull()
    expect(resultsPosition!.y).toBeGreaterThanOrEqual(searchPosition!.y + searchPosition!.height)
    expect(categoriesPosition!.y).toBeGreaterThan(resultsPosition!.y)
    await expect(page.getByText('Wireless headphones - eBay')).toBeVisible()
    await expect(page.getByText('Wireless headphones - retailer')).toBeVisible()
    await expect(
      page.getByText(/Amazon\.ca: Amazon catalogue access is unavailable\./),
    ).toBeVisible()
    await expect(page.getByText('2/3 sources responding')).toBeVisible()
  })

  test('sorts combined offers by price without mixing currencies', async ({ page }) => {
    await page.route('**/api/ebay/search?**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              item_id: 'ebay-1',
              title: 'Headphones at eBay',
              price: 120,
              currency: 'CAD',
            },
            {
              item_id: 'ebay-2',
              title: 'Headphones in USD',
              price: 5,
              currency: 'USD',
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
        body: JSON.stringify({
          items: [
            {
              id: 'catalogue-1',
              retailer: 'Retailer One',
              title: 'Headphones at retailer',
              price: 80,
              currency: 'CAD',
            },
          ],
        }),
      }),
    )

    await page.goto('/')
    await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('headphones')
    await page.getByRole('button', { name: /^search$/i }).click()
    const results = page.locator('article')
    await expect(results).toHaveCount(3)

    await page.getByRole('combobox', { name: 'Sort retailer offers' }).click()
    await page.getByRole('option', { name: 'Price: low to high' }).click()

    await expect(results.nth(0)).toContainText('Headphones at retailer')
    await expect(results.nth(1)).toContainText('Headphones at eBay')
    await expect(results.nth(2)).toContainText('Headphones in USD')
  })

  test('filters combined offers by retailer and resets the filter', async ({ page }) => {
    await page.route('**/api/ebay/search?**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              item_id: 'ebay-1',
              title: 'eBay headphones',
              price: 90,
              currency: 'CAD',
            },
          ],
        }),
      }),
    )
    await page.route('**/api/amazon/search?**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              asin: 'amazon-1',
              title: 'Amazon headphones',
              price: 95,
              currency: 'CAD',
            },
          ],
        }),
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
    const results = page.locator('article')
    await expect(results).toHaveCount(2)

    await page.getByRole('combobox', { name: 'Retailer listings', exact: true }).click()
    await page.getByRole('option', { name: 'Amazon.ca' }).click()
    await expect(results).toHaveCount(1)
    await expect(results.first()).toContainText('Amazon headphones')

    await page.getByRole('button', { name: 'Reset filters' }).click()
    await expect(results).toHaveCount(2)
    await expect(
      page.getByText('Showing 2 of 2 retailer offers and 0 Worthly products'),
    ).toBeVisible()
  })
})

test('labels retailer verification freshness separately from price recording', async ({ page }) => {
  const now = Date.now()
  const daysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString()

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
            id: 'fresh-offer',
            retailer: 'Fresh Retailer',
            title: 'Recently verified headphones',
            price: 89.99,
            currency: 'CAD',
            source: 'Retailer feed',
            source_updated_at: daysAgo(0.25),
            recorded_at: daysAgo(10),
          },
          {
            id: 'stale-offer',
            retailer: 'Stale Retailer',
            title: 'Older verified headphones',
            price: 79.99,
            currency: 'CAD',
            source: 'Retailer feed',
            source_updated_at: daysAgo(10),
            recorded_at: daysAgo(10),
          },
          {
            id: 'unknown-offer',
            retailer: 'Unknown Retailer',
            title: 'Unverified headphones',
            price: 69.99,
            currency: 'CAD',
            source: 'Retailer feed',
            recorded_at: daysAgo(2),
          },
        ],
      }),
    }),
  )

  await page.goto('/')
  await page.getByRole('textbox', { name: 'Search Worthly products' }).fill('headphones')
  await page.getByRole('button', { name: /^search$/i }).click()

  await expect(page.getByText('Recently verified', { exact: true })).toBeVisible()
  await expect(page.getByText('Verification may be out of date', { exact: true })).toBeVisible()
  await expect(page.getByText('Verification date unavailable', { exact: true })).toBeVisible()
  const freshCard = page.locator('article').filter({ hasText: 'Recently verified headphones' })
  await expect(freshCard).toContainText('Price recorded')
  await expect(freshCard).toContainText('Retailer verified')
})

test.describe('Worthly visual and theme quality', () => {
  test('captures stable desktop and mobile layouts in both themes', async ({ page }, testInfo) => {
    const viewports = [
      { name: 'desktop', width: 1440, height: 1000 },
      { name: 'mobile', width: 390, height: 844 },
    ]

    for (const viewport of viewports) {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      })

      for (const theme of ['light', 'dark'] as const) {
        await page.goto('/')
        await page.evaluate((selectedTheme) => {
          localStorage.setItem('worthly-theme', selectedTheme)
          document.documentElement.classList.toggle('dark', selectedTheme === 'dark')
        }, theme)
        await page.reload()

        await expect(
          page.getByRole('heading', {
            name: /know the price\. know the value\. buy smarter\./i,
          }),
        ).toBeVisible()

        const screenshot = await page.screenshot({
          fullPage: true,
          animations: 'disabled',
          caret: 'hide',
        })
        expect(screenshot.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        expect(screenshot.byteLength).toBeGreaterThan(20_000)
        await testInfo.attach(`layout-${viewport.name}-${theme}`, {
          body: screenshot,
          contentType: 'image/png',
        })
      }
    }
  })

  test('keeps the price intelligence card readable in light and dark mode', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })

    const expected = {
      light: { background: 'rgb(255, 255, 255)', foreground: 'rgb(15, 29, 54)' },
      dark: { background: 'rgb(18, 29, 46)', foreground: 'rgb(241, 245, 249)' },
    } as const

    for (const theme of ['light', 'dark'] as const) {
      await page.goto('/')
      await page.evaluate((selectedTheme) => {
        localStorage.setItem('worthly-theme', selectedTheme)
        document.documentElement.classList.toggle('dark', selectedTheme === 'dark')
      }, theme)
      await page.reload()

      const intelligenceCard = page.getByTestId('price-intelligence-card')
      await expect(intelligenceCard).toBeVisible()
      await expect(intelligenceCard).toHaveCSS('background-color', expected[theme].background)
      await expect(intelligenceCard).toHaveCSS('color', expected[theme].foreground)
      await expect(intelligenceCard.getByText('Make every price count')).toBeVisible()
      await expect(
        intelligenceCard.getByRole('link', { name: /explore product prices/i }),
      ).toBeVisible()
    }
  })

  test('keeps the top navigation and hero readable in light and dark mode', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })

    for (const theme of ['light', 'dark'] as const) {
      await page.goto('/')
      await page.evaluate((selectedTheme) => {
        localStorage.setItem('worthly-theme', selectedTheme)
        document.documentElement.classList.toggle('dark', selectedTheme === 'dark')
      }, theme)
      await page.reload()

      const hero = page.getByRole('heading', {
        name: /know the price\. know the value\. buy smarter\./i,
      })
      await expect(hero).toBeVisible()
      await expect(hero).toHaveCSS(
        'color',
        theme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(16, 28, 44)',
      )
      await expect(page.getByRole('textbox', { name: 'Search Worthly products' })).toBeVisible()
    }
  })
})

test('does not crash when saved price alert data is malformed', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('worthly-price-alerts', '{not valid json')
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Price alerts' })).toBeVisible()
  await expect(page.getByText('No price targets yet')).toBeVisible()
})

test('allows shoppers to edit a saved price target', async ({ page }) => {
  await page.route('**/api/products?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        {
          id: 42,
          name: 'Wireless headphones',
          brand: 'Worthly Audio',
          category: 'Electronics',
          description: null,
          model_number: null,
          image_url: null,
        },
      ]),
    }),
  )

  await page.goto('/')
  await page.getByRole('heading', { name: 'Price alerts' }).scrollIntoViewIfNeeded()
  await page.getByRole('combobox', { name: 'Choose a product for your price alert' }).click()
  await page.getByRole('option', { name: 'Wireless headphones' }).click()
  await page.getByLabel('Target price (CAD)').fill('99.99')
  await page.getByRole('button', { name: 'Save price target' }).click()
  await expect(page.getByText('Target below $99.99')).toBeVisible()

  await page
    .getByRole('button', { name: 'Edit target for Wireless headphones, product 42' })
    .click()
  await page
    .getByRole('spinbutton', { name: 'New target price for Wireless headphones' })
    .fill('75.50')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Target below $75.50')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Edit target for Wireless headphones, product 42' }),
  ).toBeVisible()
})
