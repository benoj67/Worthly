import { expect, test } from '@playwright/test'

test.describe('Worthly storefront', () => {
  test('loads the homepage and exposes the product search', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveTitle(/worthly/i)
    await expect(page.getByRole('heading', { name: /know the price.*know the value.*buy smarter/i })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Search Worthly products' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^search$/i })).toBeVisible()
  })

  test('persists the selected colour theme after reload', async ({ page }) => {
    await page.goto('/')
    const themeToggle = page.getByRole('button', { name: /switch to (dark|light) mode/i }).first()
    await expect(themeToggle).toBeVisible()
    const nextTheme = (await themeToggle.getAttribute('aria-label')) === 'Switch to light mode' ? 'light' : 'dark'
    await themeToggle.click()
    await expect.poll(() => page.evaluate(() => localStorage.getItem('worthly-theme'))).toBe(nextTheme)
    await expect(page.locator('html')).toHaveClass(nextTheme === 'dark' ? /dark/ : /^(?!.*dark)/)
    await page.reload()
    await expect.poll(() => page.evaluate(() => localStorage.getItem('worthly-theme'))).toBe(nextTheme)
    await expect(page.locator('html')).toHaveClass(nextTheme === 'dark' ? /dark/ : /^(?!.*dark)/)
  })

  test('keeps the search usable on a mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    const search = page.getByRole('textbox', { name: 'Search Worthly products' })
    await expect(search).toBeVisible()
    await search.fill('wireless headphones')
    await expect(search).toHaveValue('wireless headphones')
    await expect(page.getByRole('button', { name: /^search$/i })).toBeVisible()
  })
})
