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

  test('general service headcount can be corrected', async ({ page }) => {
    const editButton = page.getByRole('button', { name: /^Edit .+ headcount for/ }).first()
    await expect(editButton).toBeVisible()
    const editLabel = await editButton.getAttribute('aria-label')
    expect(editLabel).toBeTruthy()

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

    const row = page.getByRole('row').filter({
      has: page.getByRole('button', { name: editLabel! }),
    })
    await expect(row.getByText('777', { exact: true })).toBeVisible()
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

    // The edit button's label includes the topic, so assert on the unique topic
    // text in the refreshed table instead of filtering by the old label.
    await expect(page.getByText(topic).first()).toBeVisible()
  })
})
