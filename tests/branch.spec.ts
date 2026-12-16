import { test, expect, type Page } from '@playwright/test'

async function signIn(page: Page, name: string) {
  await page.goto('/')
  await expect(page).toHaveURL(/sign-in/)
  await page.getByLabel('Email address').fill(name + '@rackluno.test')
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(
    page.getByRole('heading', { name: 'Corner Pocket' }),
  ).toBeVisible()
}
test('switch branches and return signed-out visitors to sign-in', async ({
  page,
}) => {
  await signIn(page, 'manager')
  await page.getByLabel('Switch branch').selectOption({ label: 'Pasig' })
  await expect(page.getByRole('heading', { name: 'Pasig' })).toBeVisible()
  await page.reload()
  await expect(page.getByText('manager', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/sign-in/)
  await page.goto('/')
  await expect(page).toHaveURL(/sign-in/)
})
test('owner assigns cashier who refreshes permissions on a tablet', async ({
  page,
  browser,
}) => {
  const cashier = await browser.newPage({
    viewport: { width: 768, height: 1024 },
    hasTouch: true,
  })
  await signIn(cashier, 'cashier')
  await signIn(page, 'owner')
  const name = 'Branch ' + Date.now()
  await page.getByLabel('Branch name').fill(name)
  await page.getByLabel('Creation reason').fill('Expansion')
  await page.getByRole('button', { name: 'Create branch' }).click()
  await expect(page.getByText('Branch created.')).toBeVisible()
  await page
    .getByLabel('Staff member')
    .selectOption({ label: 'cashier@rackluno.test · CASHIER' })
  await page.getByLabel('Assignment reason').fill('New shift')
  await page.getByRole('button', { name: 'Grant access' }).click()
  await expect(page.getByText('Branch access granted.')).toBeVisible()
  await cashier.getByRole('button', { name: 'Refresh permissions' }).tap()
  await cashier.getByLabel('Switch branch').selectOption({ label: name })
  await expect(
    cashier.getByRole('heading', { name, exact: true }),
  ).toBeVisible()
  await expect(cashier.getByLabel('Branch name')).toHaveCount(0)
  await cashier.close()
})
