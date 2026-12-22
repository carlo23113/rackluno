import { test, expect } from '@playwright/test'

test('recover an employee account by local email and then change its password', async ({
  page,
  request,
}) => {
  test.skip(
    process.env.TEST_MAILPIT !== '1',
    'Requires the local development inbox',
  )
  const email = crypto.randomUUID() + '@rackluno.test'
  const password = crypto.randomUUID()
  const changed = crypto.randomUUID()
  const login = async (address: string, secret: string) => {
    await page.getByLabel('Email address').fill(address)
    await page.getByLabel('Password', { exact: true }).fill(secret)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  }
  await page.goto('/sign-in')
  await login('owner@rackluno.test', process.env.DEMO_PASSWORD!)
  await page.getByRole('button', { name: 'Users', exact: true }).click()
  await page.getByRole('button', { name: 'Create staff account' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Email address').fill(email)
  await dialog.getByLabel(/Password/).fill(crypto.randomUUID())
  await dialog
    .getByRole('combobox', { name: 'Branch', exact: true })
    .selectOption({ label: 'Makati' })
  await dialog.getByLabel('Reason').fill('Test recovery')
  await dialog.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Staff account created.')).toBeVisible()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByRole('button', { name: 'Sign out on this device' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('link', { name: 'Forgot password?' }).click()
  await expect(
    page.getByRole('heading', { name: 'Forgot password?' }),
  ).toBeVisible()
  await page.getByLabel('Email address').fill(email)
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByText('Check your email')).toBeVisible()
  const inbox = 'http://127.0.0.1:8025/api/v1'
  let messageId = ''
  await expect
    .poll(async () => {
      const response = await request.get(inbox + '/search', {
        params: { query: 'to:' + email },
      })
      const data = await response.json()
      messageId = data.messages[0]?.ID
      return !!messageId
    })
    .toBe(true)
  const message = await (
    await request.get(inbox + '/message/' + messageId)
  ).json()
  const fragment = message.Text.match(/#reset-[A-Za-z0-9_-]{64}/)?.[0]
  if (!fragment) throw new Error('Missing reset link')
  await page.goto('/reset-password' + fragment)
  const update = async (secret: string) => {
    await page.getByLabel('New password', { exact: true }).fill(secret)
    await page.getByLabel('Confirm new password').fill(secret)
    await page.getByRole('button', { name: 'Update password' }).click()
    await expect(page.getByText(/Password updated/)).toBeVisible()
  }
  await update(password)
  await login(email, password)
  await page.getByRole('button', { name: 'Change password' }).click()
  await dialog.getByLabel('Current password').fill(password)
  await update(changed)
  await login(email, changed)
})
