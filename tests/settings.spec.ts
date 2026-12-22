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
})
