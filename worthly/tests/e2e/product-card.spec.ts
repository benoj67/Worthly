import { expect, test } from '@playwright/test'

test(
  'shows a useful fallback when a catalogue product image fails to load',
  async ({ page }) => {
      await page.route('https://worthly-api.onrender.com/api/products?**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: 901,
              name: 'Sample broken-image product',
              brand: 'Worthly Test',
              category: 'Electronics',
              description: null,
              model_number: 'TEST-901',
              image_url: 'https://images.example.test/broken-product-image.jpg',
            },
          ]),
        }),
      )
      await page.route('https://worthly-api.onrender.com/api/categories', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
      )
      await page.route('https://images.example.test/**', (route) =>
        route.fulfill({ status: 404, body: 'Not found' }),
      )

      await page.goto('/')

        await expect(page.getByRole('heading', { name: 'Sample broken-image product' })).toBeVisible()
        await expect(page.getByText('Product image unavailable')).toBeVisible()

  },
)