import { test, expect, type Page } from '@playwright/test'

/**
 * Attendance corrections: both service headcounts and team meeting rosters can
 * be edited after they are recorded. The sheet reopens pre-filled and the
 * original recorder stays on the record.
 */

const BASE_URL = 'http://localhost:3000'

async function signInAs(page: Page, role: 'admin' | 'team_lead' | 'hall_rep' | 'finance') {
  await page.context().addCookies([{ name: 'eccf-dev-role', value: role, url: BASE_URL }])
}

test.describe.configure({ timeout: 120_000 })

test.describe('Attendance editing', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await signInAs(page, 'admin')
    await page.goto('/dashboard/attendance', {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    })
    await expect(page.getByRole('heading', { name: 'Attendance', level: 1 })).toBeVisible({
      timeout: 30_000,
    })
  })

  test('record sheet defaults to the current service types with breakdown open', async ({
    page,
  }) => {
    const recordButton = page.getByRole('button', { name: 'Record attendance' }).first()

    await expect(async () => {
      await recordButton.click()
      await expect(
        page.getByRole('heading', { name: 'Record service headcount' })
      ).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })

    // Demographic breakdown starts expanded for a fresh recording.
    const breakdownToggle = page.getByRole('button', { name: /Demographic breakdown/i })
    await expect(breakdownToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('#att-breakdown-panel')).toBeVisible()

    // Current service type list: Worship Service, Word Service, Special Programme.
    await page.getByRole('combobox', { name: 'Service type' }).click()
    await expect(page.getByRole('option', { name: 'Worship Service' })).toBeVisible()
    await expect(page.getByRole('option', { name: 'Word Service' })).toBeVisible()
    await expect(page.getByRole('option', { name: 'Wonder Service' })).toBeVisible()
    await expect(page.getByRole('option', { name: 'Academic Challenge' })).toBeVisible()
    await expect(page.getByRole('option', { name: 'Special Programme' })).toBeVisible()
    await expect(page.getByRole('option', { name: 'Sunday Service' })).toHaveCount(0)
    await expect(page.getByRole('option', { name: 'Academic Service' })).toHaveCount(0)
    await expect(page.getByRole('option', { name: 'Wednesday Bible Study' })).toHaveCount(0)
  })

  test('general service headcount can be corrected', async ({ page }) => {
    const editButton = page.getByRole('button', { name: /^Edit .+ headcount for/ }).first()
    await expect(editButton).toBeVisible()

    await expect(async () => {
      await editButton.click()
      await expect(page.getByRole('heading', { name: 'Edit service headcount' })).toBeVisible({
        timeout: 2000,
      })
    }).toPass({ timeout: 30_000 })

    await page.getByLabel('Total headcount').fill('777')
    await page.getByRole('button', { name: 'Save changes' }).click()

    await expect(page.getByText(/headcount \(777\) updated\./)).toBeVisible({
      timeout: 20_000,
    })
  })

  test('team meeting attendance can be corrected', async ({ page }) => {
    const teamTab = page.getByRole('tab', { name: /Team Rosters/ })
    await expect(async () => {
      await teamTab.click()
      await expect(teamTab).toHaveAttribute('aria-selected', 'true', { timeout: 2000 })
    }).toPass({ timeout: 30_000 })

    const editButton = page
      .getByRole('button', { name: /^Edit meeting attendance for/ })
      .first()
    await expect(editButton).toBeVisible()
    const editLabel = await editButton.getAttribute('aria-label')
    expect(editLabel).toBeTruthy()

    await expect(async () => {
      await editButton.click()
      await expect(
        page.getByRole('heading', { name: 'Edit team meeting attendance' })
      ).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })

    const topic = `Corrected topic ${Date.now()}`
    await page.getByLabel('Meeting topic').fill(topic)
    await page.getByRole('button', { name: 'Save changes' }).click()

    await expect(page.getByText(/Updated \d+ attendees for/)).toBeVisible({ timeout: 20_000 })
  })
})
