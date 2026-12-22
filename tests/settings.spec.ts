import { test, expect } from '@playwright/test'

test('owner saves business defaults and branch overrides on mobile', async ({
  page,
}) => {
  await page.goto('/sign-in')
  await page.getByLabel('Email address').fill('owner@rackluno.test')
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.DEMO_PASSWORD!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click()
  await click('Settings')
  await expect(page).toHaveURL(/\/settings$/)
  await page.getByLabel('Switch branch').selectOption({ label: 'Makati' })
  const dialog = page.getByRole('dialog')
  const save = async () => {
    await dialog
      .getByLabel('Reason for change')
      .fill('Updated shop information')
    await click('Save settings')
    await expect(dialog).toBeHidden()
  }
  await click('Edit business settings')
  await expect(
    dialog.getByRole('button', { name: 'Save settings' }),
  ).toBeDisabled()
  await dialog.getByLabel('Phone').fill('0917 555 0101')
  await dialog.getByLabel('Receipt footer').fill('Visit us again')
  await save()
  await expect(page.getByText('Business settings saved.')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await click('Branches')
  await click('Branch settings')
  await click('Edit branch settings')
  await dialog.getByLabel('Address').fill('10 Club Lane')
  await dialog.getByLabel('Opening hours').fill('Daily, 9 AM to midnight')
  await dialog.getByLabel('Receipt footer').fill('See you in Makati')
  await expect(dialog.getByText('0917 555 0101')).toBeVisible()
  await expect(dialog.getByText('See you in Makati')).toBeVisible()
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await save()
  await expect(page.getByText('Branch settings saved.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('See you in Makati')).toBeVisible()
  await page.getByLabel('Switch branch').selectOption({ label: 'Pasig' })
  await expect(page.getByText('See you in Makati')).toHaveCount(0)
  await expect(page.getByText('10 Club Lane')).toHaveCount(0)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await click('Business operating hours')
  const choose = (name: string, value: string) =>
    dialog.getByRole('combobox', { name, exact: true }).selectOption(value)
  await choose('Schedule', 'custom')
  await choose('Monday', 'custom')
  await dialog.getByLabel('Monday opens').fill('18:00')
  await dialog.getByLabel('Monday closes').fill('02:00')
  await click('Copy Monday to all days')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await save()
  await expect(page.getByText(/Daily 18:00–02:00/)).toHaveCount(2)
  await click('Branch operating hours')
  await choose('Schedule', 'custom')
  await choose('Monday', 'closed')
  await click('Copy Monday to all days')
  await save()
  await expect(page.getByText('Daily Closed')).toBeVisible()
  await click('Floor')
  await expect(page.getByText(/Closed · Existing sessions/)).toBeVisible()
  await click('Calendar')
  await expect(page.getByText('Closed all day')).toBeVisible()
  await click('Settings')
  await click('Branch operating hours')
  await choose('Schedule', 'default')
  await save()
  await expect(page.getByText(/Daily 18:00–02:00/)).toHaveCount(2)
  await click('Business operating hours')
  await choose('Schedule', 'default')
  await save()
  await expect(page.getByText(/Open 24 hours daily/)).toHaveCount(2)
  await click('Branch operating hours')
  await choose('Schedule', 'custom')
  await choose('Monday', 'custom')
  await save()
  await click('Calendar')
  const monday = new Date(Date.now() + 14 * 86400000)
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7))
  const date = (i: number) =>
    new Date(monday.getTime() + i * 86400000).toISOString().slice(0, 10)
  await page.getByLabel('Calendar date').fill(date(0))
  for (const day of [0, 1, 2, 3, 4, 5, 6, 0]) {
    await click(date(day))
    const grid = page.getByRole('table', {
      name: 'Table availability for ' + date(day),
    })
    await expect(grid).toBeVisible()
    await expect(page.locator('.day-hours')).toContainText(
      day === 0 ? '09:00–22:00' : 'Open 24 hours',
    )
    const count = await grid.locator('tbody tr').first().locator('td').count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < 4; i++) {
      await page
        .getByRole('group', { name: 'Time range' })
        .getByRole('button')
        .nth(i)
        .click()
      const closed = day === 0 ? [12, 6, 0, 4][i]! : 0
      await expect(grid.locator('td .block[data-state="Closed"]')).toHaveCount(
        count * closed,
      )
    }
  }
  await click('Settings')
  await click('Branch operating hours')
  await choose('Schedule', 'default')
  await save()
})
