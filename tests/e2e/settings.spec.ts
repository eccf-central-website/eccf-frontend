import { test, expect, type Page } from '@playwright/test'

/**
 * Settings is now a personal preferences surface open to every signed-in
 * dashboard user: profile photo, identity details, and appearance theme.
 * Workforce operations (roster CSV import, offboarding, directory sync) were
 * removed from Settings; offboarding lives in the Workers directory.
 */

const BASE_URL = 'http://localhost:3000'

// 1x1 transparent PNG, enough to exercise the client-side compression canvas.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

async function signInAs(page: Page, role: string) {
  await page.context().addCookies([{ name: 'eccf-dev-role', value: role, url: BASE_URL }])
}

async function openSettings(page: Page) {
  await page.goto('/dashboard/settings', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible({
    timeout: 30_000,
  })
}

test.describe.configure({ timeout: 90_000 })

test.describe('Personal Settings', () => {
  test('every dashboard role can open Settings', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })

    for (const role of ['admin', 'team_lead', 'hall_rep', 'finance'] as const) {
      await page.context().clearCookies()
      await signInAs(page, role)
      await openSettings(page)
      await expect(page).toHaveURL(/\/dashboard\/settings$/)
    }
  })

  test('Settings exposes no privileged roster tools', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signInAs(page, 'admin')
    await openSettings(page)

    await expect(
      page.getByRole('button', {
        name: /Worker CSV Roster|Worker Offboarding|Member Directory Sync/i,
      })
    ).toHaveCount(0)
    await expect(page.getByText(/Settings & Admin Tools/i)).toHaveCount(0)
    await expect(page.getByText(/Member Directory Sync/i)).toHaveCount(0)
  })

  test('profile card shows identity details and 44px photo control', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signInAs(page, 'admin')
    await openSettings(page)

    const main = page.locator('main')
    await expect(main.getByText('Osaro Igbinedion', { exact: true })).toBeVisible()
    await expect(main.getByText('admin@eccf.org', { exact: true })).toBeVisible()
    await expect(main.getByText('Leadership role', { exact: true })).toBeVisible()

    const changePhoto = page.getByRole('button', { name: 'Change photo' })
    await expect(changePhoto).toBeVisible()
    // 44px on touch layouts, 40px from the md breakpoint (matches dashboard controls).
    await expect
      .poll(async () =>
        changePhoto.evaluate((button) => Math.round(button.getBoundingClientRect().height))
      )
      .toBeGreaterThanOrEqual(40)
  })

  test('team rows separate teams led from team membership', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signInAs(page, 'team_lead')
    await openSettings(page)

    const main = page.locator('main')
    await expect(main.getByText('Teams led', { exact: true })).toBeVisible()
    await expect(main.getByText('Media (Lead)', { exact: true })).toBeVisible()
    await expect(main.getByText('Team membership', { exact: true })).toBeVisible()
    await expect(main.getByText('Media, Technical', { exact: true })).toBeVisible()

    // The generic "Exco" label must never stand in for a real team.
    await expect(main.getByText('Exco', { exact: true })).toHaveCount(0)
  })

  test('theme choice persists across reloads', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signInAs(page, 'admin')
    await openSettings(page)

    const html = page.locator('html')
    // Dashboard routes default to dark when nothing is stored yet.
    await expect(html).toHaveClass(/dark/)

    // Retry the click until React hydration has attached the handler.
    await expect(async () => {
      await page.getByRole('button', { name: /^Light/ }).click()
      await expect(html).not.toHaveClass(/dark/, { timeout: 2000 })
    }).toPass({ timeout: 30_000 })

    await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(html).not.toHaveClass(/dark/)

    await expect(async () => {
      await page.getByRole('button', { name: /^Dark/ }).click()
      await expect(html).toHaveClass(/dark/, { timeout: 2000 })
    }).toPass({ timeout: 30_000 })
  })

  test('profile photo can be updated from Settings', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signInAs(page, 'admin')
    await openSettings(page)

    await expect(async () => {
      await page.getByRole('button', { name: 'Change photo' }).click()
      await expect(page.getByRole('dialog')).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await expect(page.getByText('Update Profile Picture')).toBeVisible()

    await page.getByLabel('Choose profile picture file').setInputFiles({
      name: 'portrait.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    })

    await expect(page.getByText(/Ready to save/)).toBeVisible()

    await page.getByRole('button', { name: 'Save Photo' }).click()
    await expect(page.getByText('Profile picture updated successfully!')).toBeVisible({
      timeout: 20_000,
    })
  })
})
