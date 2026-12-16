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

test('live floor syncs, recovers missed changes and keeps a paused transfer on refresh', async ({
  page,
  browser,
}) => {
  test.setTimeout(60000)
  const observer = await browser.newPage({
    viewport: { width: 768, height: 1024 },
    hasTouch: true,
  })
  await Promise.all([signIn(page, 'owner'), signIn(observer, 'cashier')])
  for (const client of [page, observer]) {
    await client.getByLabel('Switch branch').selectOption({ label: 'Makati' })
    await expect(client.getByText(/^Connected/)).toBeVisible()
  }
  const name = 'Pool ' + Date.now()
  const to = name + ' B'
  const tile = (client: Page, label: string) =>
    client
      .locator('.table-tile')
      .filter({ has: client.getByText(label, { exact: true }) })
  const panel = page.getByRole('dialog')
  const click = async (name: string) =>
    panel.getByRole('button', { name, exact: true }).click()
  const finish = async (name: string) => {
    await panel.getByLabel('Reason', { exact: true }).fill('Operator request')
    await click(name)
    await expect(panel).toBeHidden()
  }
  for (const label of [name, to]) {
    await page.getByRole('button', { name: 'Add table' }).click()
    await panel.getByLabel('Table name').fill(label)
    await panel.getByLabel('Hourly rate').fill(label === to ? '350' : '200')
    await finish('Save table')
    await expect(tile(observer, label)).toContainText('Available')
  }
  await tile(page, to).click()
  await click('Table settings')
  await panel.getByLabel('Maintenance').check()
  await finish('Save settings')
  await expect(tile(observer, to)).toContainText('Maintenance')
  await tile(page, to).click()
  await click('Table settings')
  await panel.getByLabel('Maintenance').uncheck()
  await finish('Save settings')
  await tile(page, name).click()
  await click('Start play')
  await expect(tile(observer, name)).toContainText('Playing')
  await expect(tile(observer, name)).not.toContainText('00:00:00')
  await observer.context().setOffline(true)
  await expect(observer.getByText(/Offline/)).toBeVisible()
  await expect(tile(observer, name)).toBeDisabled()
  await tile(page, name).click()
  await panel.getByLabel('Pause reason').fill('Short break')
  await click('Pause')
  await expect(tile(page, name)).toContainText('Paused')
  await tile(page, name).click()
  await click('Transfer')
  await panel.getByLabel('Destination').selectOption({ label: to })
  await finish('Confirm transfer')
  await expect(tile(observer, to)).toContainText('Available')
  await observer.context().setOffline(false)
  await expect(tile(observer, to)).toContainText('Paused')
  await observer.reload()
  await expect(tile(observer, to)).toContainText('Paused')
  await expect(tile(observer, to)).toContainText('₱200.00')
  await expect(tile(observer, name)).toContainText('Available')
  await tile(observer, to).tap()
  await observer.getByRole('button', { name: 'Resume' }).tap()
  await expect(tile(page, to)).toContainText('Playing')
  await tile(page, to).click()
  await click('Stop play')
  await finish('Confirm stop')
  await expect(tile(observer, to)).toContainText('Awaiting settlement')
  await observer.close()
})
