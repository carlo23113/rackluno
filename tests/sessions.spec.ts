import { test, expect, type Page } from '@playwright/test'

test('owner and employee can end sessions across devices without disabling the account', async ({
  page,
  browser,
  baseURL,
}) => {
  const email = crypto.randomUUID() + '@rackluno.test'
  const password = crypto.randomUUID()
  async function login(
    device: Page,
    address = email,
    secret: string = password,
  ) {
    await device.goto('/sign-in')
    await device.getByLabel('Email address').fill(address)
    await device.getByLabel('Password', { exact: true }).fill(secret)
    await device.getByRole('button', { name: 'Sign in' }).click()
    await expect(
      device.getByRole('button', { name: 'Sign out', exact: true }),
    ).toBeVisible()
  }
  await login(page, 'owner@rackluno.test', process.env.DEMO_PASSWORD!)
  await page.getByRole('button', { name: 'Users', exact: true }).click()
  await page.getByRole('button', { name: 'Create staff account' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Email address').fill(email)
  await dialog.getByLabel(/Password/).fill(password)
  await dialog
    .getByRole('combobox', { name: 'Branch', exact: true })
    .selectOption({ label: 'Makati' })
  await dialog.getByLabel('Reason').fill('Session test')
  await dialog.getByRole('button', { name: 'Create account' }).click()
  const row = page.getByRole('listitem').filter({ hasText: email })
  await expect(row).toBeVisible()
  const phone = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
  })
  const desktop = await browser.newPage({ baseURL })
  try {
    await Promise.all([login(phone), login(desktop)])
    await row.getByRole('button', { name: 'Force logout' }).click()
    const confirm = dialog.getByRole('button', { name: 'Force logout' })
    await expect(confirm).toBeDisabled()
    await dialog.getByLabel('Reason').fill('Lost device')
    await confirm.click()
    await expect(page.getByText(/signed out on all devices/)).toBeVisible()
    for (const device of [phone, desktop]) {
      await device.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect(device).toHaveURL(/sign-in/)
    }
    await Promise.all([login(phone), login(desktop)])
    await phone.getByRole('button', { name: 'Sign out', exact: true }).click()
    await phone.getByRole('button', { name: 'Sign out on all devices' }).click()
    await expect(phone).toHaveURL(/sign-in/)
    await desktop.reload()
    await expect(desktop).toHaveURL(/sign-in/)
    await login(desktop)
    await expect(row).toContainText('Active')
  } finally {
    await Promise.all([phone.close(), desktop.close()])
  }
})
