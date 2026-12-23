import { readFile } from 'node:fs/promises'
import { readWorkbook } from '../apps/web/test/workbook'
import { test, expect, type Page } from '@playwright/test'

async function downloadReports(page: Page, kind: 'overview' | 'closing') {
  for (const [name, extension] of [
    ['PDF', 'pdf'],
    ['Excel', 'xlsx'],
  ] as const) {
    const wait = page.waitForEvent('download', { timeout: 15000 })
    await page
      .getByRole('button', { name: 'Export ' + name, exact: true })
      .click()
    const file = await wait
    expect(file.suggestedFilename()).toContain('RackLuno-' + kind + '-')
    expect(file.suggestedFilename().endsWith('.' + extension)).toBe(true)
    const path = await file.path()
    if (extension === 'xlsx') return readWorkbook(path)
    const bytes = await readFile(path)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.toString('latin1')).toMatch(/\/Count [2-9]\d*/)
    expect(bytes.subarray(-10).toString()).toContain('%%EOF')
  }
  throw new Error('Missing Excel download')
}

async function signIn(page: Page, name: string) {
  await page.goto('/')
  await expect(page).toHaveURL(/sign-in/)
  await page.getByLabel('Email address').fill(name + '@rackluno.test')
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.DEMO_PASSWORD!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(
    page.getByRole('heading', { name: 'Corner Pocket' }),
  ).toBeVisible()
}
test('switch branches and return signed-out visitors to sign-in', async ({
  page,
}) => {
  await signIn(page, 'manager')
  const nav = page.getByRole('navigation', { name: 'Workspace' })
  await page.getByRole('button', { name: 'Hide sidebar' }).press('Enter')
  await expect(nav).toBeHidden()
  await page.getByRole('button', { name: 'Show sidebar' }).press('Enter')
  await expect(nav).toBeVisible()
  await page.getByLabel('Switch branch').selectOption({ label: 'Pasig' })
  await expect(page.getByRole('heading', { name: 'Pasig' })).toBeVisible()
  await page.reload()
  await expect(page.getByText('manager', { exact: true })).toBeVisible()
  await test.step('Manage a product and verify its thumbnail in POS', () =>
    manageProduct(page))
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByRole('button', { name: 'Sign out on this device' }).click()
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
  await expect(page.getByLabel('Branch name')).toHaveCount(0)
  const name = 'Branch ' + Date.now()
  await page.getByRole('button', { name: 'Branches', exact: true }).click()
  await expect(page).toHaveURL(/\/branches$/)
  await page.getByLabel('Find a branch').fill('Pasig')
  await page.getByRole('button', { name: /Pasig .*staff/ }).click()
  await expect(
    page.getByRole('heading', { name: 'Staff at Pasig' }),
  ).toBeVisible()
  await test.step('Open a branch display without signing in and revoke it', async () => {
    await page.getByRole('button', { name: 'Enable display' }).click()
    const link = await page.getByLabel('Display link').inputValue()
    const screen = await browser.newPage({
      viewport: { width: 1280, height: 720 },
    })
    try {
      await screen.goto(link)
      await expect(screen.getByRole('heading', { name: 'Pasig' })).toBeVisible()
      await expect(screen.getByRole('article').first()).toBeVisible()
      await expect(screen.getByRole('banner')).toHaveCount(0)
      await expect(
        screen.getByRole('button', { name: 'Sign out' }),
      ).toHaveCount(0)
      page.once('dialog', (dialog) => dialog.accept())
      await page.getByRole('button', { name: 'Disable display' }).click()
      await expect(screen.getByText(/Display unavailable/)).toBeVisible()
      await expect(screen.getByRole('article')).toHaveCount(0)
    } finally {
      await screen.close()
    }
  })
  await page.getByRole('button', { name: 'Create branch', exact: true }).click()
  const creation = page.getByRole('dialog', { name: 'Create a branch' })
  await creation.getByLabel('Branch name').fill('Cancelled draft')
  await page.keyboard.press('Escape')
  await expect(creation).not.toBeVisible()
  await page.getByRole('button', { name: 'Create branch', exact: true }).click()
  await expect(creation.getByLabel('Branch name')).toHaveValue('')
  await creation.getByLabel('Branch name').fill(name)
  await creation.getByLabel('Creation reason').fill('Expansion')
  await page
    .getByRole('dialog', { name: 'Create a branch' })
    .getByRole('button', { name: 'Create branch', exact: true })
    .click()
  await expect(page.getByText('Branch created.')).toBeVisible()
  await expect(creation).not.toBeVisible()
  await page.getByRole('button', { name: 'Create branch', exact: true }).click()
  await creation.getByLabel('Branch name').fill(name)
  await creation.getByLabel('Creation reason').fill('Duplicate check')
  await creation
    .getByRole('button', { name: 'Create branch', exact: true })
    .click()
  await expect(creation.getByRole('alert')).toContainText(
    'A branch with that name already exists.',
  )
  await creation.getByRole('button', { name: 'Close create branch' }).click()
  await page
    .getByLabel('Staff member')
    .selectOption({ label: 'cashier@rackluno.test · CASHIER' })
  await page.getByLabel('Assignment reason').fill('New shift')
  await page.getByRole('button', { name: 'Grant access' }).click()
  await expect(page.getByText('Branch access granted.')).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Staff at ' + name }),
  ).toBeVisible()
  await expect(
    page.getByRole('listitem').filter({ hasText: 'cashier@rackluno.test' }),
  ).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await cashier.getByRole('button', { name: 'Refresh permissions' }).tap()
  await cashier.getByLabel('Switch branch').selectOption({ label: name })
  await expect(
    cashier.getByRole('heading', { name, exact: true }),
  ).toBeVisible()
  await expect(cashier.getByLabel('Branch name')).toHaveCount(0)
  await expect(cashier.getByRole('button', { name: 'Reports' })).toHaveCount(0)
  await expect(
    cashier.getByRole('button', { name: 'Stock & expenses' }),
  ).toHaveCount(0)
  await expect(
    cashier.getByRole('button', { name: 'Branches', exact: true }),
  ).toHaveCount(0)
  await cashier.goto('/products')
  await expect(cashier).toHaveURL(/\/$/)
  await expect(
    cashier.getByRole('button', { name: 'Products', exact: true }),
  ).toHaveCount(0)
  await cashier.goto('/users')
  await expect(cashier).toHaveURL(/\/$/)
  await expect(
    cashier.getByRole('button', { name: 'Users', exact: true }),
  ).toHaveCount(0)
  await cashier.goto('/branches')
  await expect(cashier).toHaveURL(/\/$/)
  await expect(cashier.getByLabel('Branch name')).toHaveCount(0)
  await cashier.goto('/inventory')
  await expect(cashier).toHaveURL(/\/$/)
  await expect(
    cashier.getByRole('heading', { name: 'Live floor' }),
  ).toBeVisible()
  await cashier.goto('/billing')
  await expect(cashier).toHaveURL(/\/$/)
  await cashier.goto('/tables')
  await expect(cashier).toHaveURL(/\/$/)
  await cashier.close()
  await page.setViewportSize({ width: 1280, height: 900 })
  await test.step('Save the new branch layout and open live controls', () =>
    arrangeRoom(page, name))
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

test('record, print and refund a split sale, then reconcile the drawer', async ({
  page,
}) => {
  test.setTimeout(60000)
  await signIn(page, 'owner')
  await page.getByRole('button', { name: 'Branches', exact: true }).click()
  await page.getByRole('button', { name: 'Create branch', exact: true }).click()
  const branchName = 'Register ' + Date.now()
  await page.getByLabel('Branch name').fill(branchName)
  await page.getByLabel('Creation reason').fill('Register test')
  await page
    .getByRole('dialog', { name: 'Create a branch' })
    .getByRole('button', { name: 'Create branch', exact: true })
    .click()
  await expect(page.getByText('Branch created.')).toBeVisible()
  await page.getByRole('button', { name: 'Floor', exact: true }).click()
  const modal = page.getByRole('dialog')
  const click = (name: string) =>
    modal.getByRole('button', { name, exact: true }).click()
  const close = () => click('Close register')
  const openRegister = () =>
    page.getByRole('button', { name: 'Register', exact: true }).click()
  const name = 'POS ' + Date.now()
  const tile = page.locator('.table-tile').filter({ hasText: name })
  await openRegister()
  await modal.getByLabel('Opening cash (PHP)').fill('100')
  await click('Open shift')
  await expect(modal.getByText('Shift opened.')).toBeVisible()
  await modal.getByText('Add menu item').click()
  await modal.getByLabel('Item name').fill('Iced tea')
  await modal.getByLabel('Unit price').fill('35')
  await modal.getByLabel('Unit purchase cost (PHP)').fill('10.50')
  await modal.getByLabel('Opening stock').fill('8')
  await click('Save item')
  await expect(modal.getByText('Menu item added.')).toBeVisible()
  await close()
  await page.getByRole('button', { name: 'Add table' }).click()
  await modal.getByLabel('Table name').fill(name)
  // At one centavo per hour, the first half hour rounds to zero.
  await modal.getByLabel('Hourly rate').fill('0.01')
  await modal.getByLabel('Reason', { exact: true }).fill('Test sale')
  await click('Save table')
  await tile.click()
  await click('Start play')
  await expect(tile).toContainText('Playing')
  await tile.click()
  await click('Orders & bill')
  await modal
    .getByLabel('Menu item')
    .selectOption({ label: 'Iced tea · ₱35.00 · 8 available' })
  await modal.getByLabel('Quantity').fill('2')
  await click('Add to bill')
  await expect(modal).toContainText('₱70.00')
  await expect(modal.getByLabel('Menu item')).toContainText('6 available')
  await close()
  await page
    .getByRole('button', { name: 'Stock & expenses', exact: true })
    .click()
  const stock = page.getByRole('button', { name: /Iced tea/ })
  await expect(stock).toContainText('6 available · 2 reserved')
  await stock.click()
  await page
    .getByRole('combobox', { name: 'Change', exact: true })
    .selectOption({ label: 'Remove units' })
  await page.getByLabel('Units', { exact: true }).fill('7')
  await page.getByLabel('Adjustment reason').fill('Test reserved balance')
  await expect(
    page.getByRole('button', { name: 'Save adjustment' }),
  ).toBeDisabled()
  await page.getByRole('button', { name: 'Floor', exact: true }).click()
  await tile.click()
  await click('Stop play')
  await modal.getByLabel('Reason', { exact: true }).fill('Finished')
  await click('Confirm stop')
  await expect(tile).toContainText('Awaiting settlement')
  await tile.click()
  await click('Checkout')
  const cash = modal.getByLabel('Cash received')
  await cash.fill('100')
  await expect(modal.locator('.payment .change')).toContainText('₱30.00')
  await cash.clear()
  await modal.getByLabel('Maya', { exact: true }).fill('40')
  await expect(modal.getByRole('button', { name: /Settle ₱/ })).toBeDisabled()
  await modal.getByLabel('Card', { exact: true }).fill('30')
  await click('Settle ₱70.00')
  await expect(modal.locator('.sale')).toContainText('Card · Manual')
  await expect(modal.locator('.sale')).toContainText('Maya · Manual')
  await expect(tile).toContainText('Available')
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-print', 'yes')
  })
  await click('Print receipt')
  await expect(page.locator('body')).toHaveAttribute('data-print', 'yes')
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.print-copy')).toBeVisible()
  await expect(page.locator('.print-copy')).toContainText('₱70.00')
  await expect(page.locator('.print-copy')).not.toContainText('₱10.50')
  const pdf = await page.pdf({ format: 'A4' })
  expect(pdf.byteLength).toBeGreaterThan(2000)
  await expect(tile).toBeHidden()
  await page.emulateMedia({ media: 'screen' })
  await close()
  const inventory = page.getByRole('region', { name: 'Stock & expenses' })
  const inventoryButton = page.getByRole('button', {
    name: 'Stock & expenses',
    exact: true,
  })
  await inventoryButton.click()
  await expect(
    inventory.getByRole('button', { name: /Iced tea/ }),
  ).toContainText('6 units')
  await expect(
    inventory.locator('.entry').filter({ hasText: 'SALE' }),
  ).toHaveCount(1)
  await page.getByRole('button', { name: 'Reports', exact: true }).click()
  const productRow = page
    .getByRole('table', { name: 'Top products' })
    .getByRole('row')
    .filter({ hasText: branchName })
  await expect(productRow).toContainText('₱21.00')
  await expect(productRow).toContainText('₱49.00')
  await page.getByRole('button', { name: 'Daily closing' }).click()
  const closing = page.getByRole('region', {
    name: 'Daily sales closing report',
  })
  await closing.getByLabel('Closing branch').selectOption({ label: branchName })
  await expect(closing).toContainText('Review required')
  await expect(closing).toContainText('Open at cutoff')
  await expect(
    closing.getByRole('table', { name: 'Payments by method' }),
  ).toContainText('₱40.00')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.evaluate(() => document.body.removeAttribute('data-print'))
  await closing.getByRole('button', { name: 'Print report' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-print', 'yes')
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.closing-print')).toBeVisible()
  await expect(page.locator('.closing-print')).toContainText(branchName)
  expect((await page.pdf({ format: 'A4' })).byteLength).toBeGreaterThan(2000)
  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('button', { name: 'Back to floor', exact: true }).click()
  await openRegister()
  await modal.locator('.receipt-link').filter({ hasText: name }).click()
  await modal.getByText('Record full refund').click()
  await modal.getByLabel('Refund reason').fill('Returned purchase')
  await click('Confirm full refund')
  await expect(modal.locator('.sale')).toContainText('Refunded in full')
  await close()
  await inventoryButton.click()
  await expect(
    inventory.getByRole('button', { name: /Iced tea/ }),
  ).toContainText('8 units')
  await expect(
    inventory.locator('.entry').filter({ hasText: 'REFUND' }),
  ).toHaveCount(1)
  await page.getByRole('button', { name: 'Floor', exact: true }).click()
  await openRegister()
  await modal.getByLabel('Counted cash (PHP)').fill('100')
  await click('Close shift')
  await expect(modal.getByText('Shift reconciled.')).toBeVisible()
  await expect(
    modal.locator('.ledger-row').filter({ hasText: 'Variance' }),
  ).toContainText('₱0.00')
  await close()
  await page.getByRole('button', { name: 'Reports', exact: true }).click()
  await page.getByRole('button', { name: 'Daily closing' }).click()
  await closing.getByLabel('Closing branch').selectOption({ label: branchName })
  await expect(closing).toContainText('Recorded amounts match')
  await expect(closing).toContainText('Balanced')
  await expect(closing).toContainText('Counted ₱100.00')
  const workbook = await downloadReports(page, 'closing')
  expect(workbook.getWorksheet('Drawers')?.getCell('I4').value).toBe(100)
  expect(workbook.getWorksheet('Drawers')?.getCell('J4').value).toBe(0)
  expect(workbook.getWorksheet('Summary')?.getCell('B5').value).toBe(branchName)
  await closing.getByLabel('Closing date').fill('2000-01-01')
  await expect(closing).toContainText('No activity for this date')
  await page.route('**/reports/closing?*', (route) => route.abort(), {
    times: 1,
  })
  await closing.getByRole('button', { name: 'Refresh closing' }).click()
  await expect(closing.getByRole('alert')).toContainText('Could not load')
  await expect(closing.getByRole('button', { name: /Export/ })).toHaveCount(0)
  await expect(
    closing.getByRole('button', { name: 'Print report' }),
  ).toBeDisabled()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(closing).toContainText('No activity for this date')

  await page.getByRole('button', { name: 'Sales history', exact: true }).click()
  await expect(page).toHaveURL(/\/sales$/)
  const history = page.getByRole('region', { name: 'Sales history' })
  const find = history.getByLabel('Find a sale')
  const search = history.getByRole('button', { name: 'Search', exact: true })
  await find.fill('no such receipt')
  await search.click()
  await expect(history).toContainText('No receipts found')
  await find.fill(name)
  await history.getByLabel('Payment method').selectOption('MAYA')
  await history.getByLabel('Status').selectOption('refunded')
  await search.click()
  const transaction = history.getByRole('button').filter({ hasText: name })
  await expect(transaction).toContainText('Refunded')
  await expect(transaction).toContainText('₱70.00')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
  await transaction.click()
  await expect(modal.locator('.sale')).toContainText('Refunded in full')
  await page.evaluate(() => document.body.removeAttribute('data-print'))
  await click('Print receipt')
  await expect(page.locator('body')).toHaveAttribute('data-print', 'yes')
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.print-copy')).toBeVisible()
  await expect(page.locator('.print-copy')).toContainText('Refunded in full')
  await page.emulateMedia({ media: 'screen' })
  await page.keyboard.press('Escape')
  await expect(page.locator('.print-copy')).toHaveCount(0)
  await page.route('**/pos/receipts?*', (route) => route.abort(), { times: 1 })
  await history.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(history.getByRole('alert')).toContainText('Could not load')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(transaction).toBeVisible()
  await page.getByLabel('Switch branch').selectOption({ label: 'Makati' })
  await expect(history).toContainText('Makati')
  await expect(transaction).toHaveCount(0)
})

test('a manager adjusts stock and records and voids a branch expense on a tablet', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await signIn(page, 'manager')
  await page.getByLabel('Switch branch').selectOption({ label: 'Pasig' })
  const open = page.getByRole('button', {
    name: 'Stock & expenses',
    exact: true,
  })
  await open.click()
  await expect(page).toHaveURL(/\/inventory$/)
  const panel = page.getByRole('region', { name: 'Stock & expenses' })
  const suppliers = panel.getByRole('button', {
    name: 'Suppliers',
    exact: true,
  })
  await suppliers.click()
  await expect(page).toHaveURL(/inventory\?tab=suppliers$/)
  const supplierName = 'Fresh drinks ' + Date.now()
  await panel.getByRole('button', { name: 'Add supplier' }).click()
  const supplierDialog = page.getByRole('dialog')
  await supplierDialog.getByLabel('Supplier name').fill(supplierName)
  await supplierDialog.getByLabel('Contact person').fill('Jon')
  await supplierDialog.getByLabel('Phone').fill('12345')
  await supplierDialog.getByLabel('Reason').fill('New vendor')
  await supplierDialog.getByRole('button', { name: 'Save supplier' }).click()
  await expect(panel.getByRole('article', { name: supplierName })).toBeVisible()
  await panel.getByRole('button', { name: 'Stock', exact: true }).click()
  const item = panel.getByRole('button', { name: /Iced tea/ })
  const initial = Number(
    (await item.locator('strong').innerText()).split(' ')[0],
  )
  await item.click()
  await panel.getByLabel('Alert at or below').fill(String(initial))
  await panel.getByRole('button', { name: 'Save threshold' }).click()
  await expect(item).toContainText('Low stock')
  await expect(open.locator('.pending-total')).toBeVisible()
  await panel.getByRole('button', { name: 'Alerts only' }).click()
  await expect(item).toBeVisible()
  await panel.getByRole('button', { name: 'All products' }).click()
  await item.click()
  await panel
    .getByLabel('Preferred supplier')
    .selectOption({ label: supplierName })
  await panel.getByLabel('Supplier change reason').fill('Weekly delivery')
  await panel.getByRole('button', { name: 'Save preferred supplier' }).click()
  await expect(panel.getByText('Preferred supplier updated.')).toBeVisible()
  await suppliers.click()
  await panel.getByLabel('Search suppliers').fill('Iced tea')
  await panel.getByRole('button', { name: 'Restock Iced tea' }).click()
  await expect(
    panel.getByLabel('Delivery supplier').locator('option:checked'),
  ).toHaveText(supplierName)
  await panel.getByLabel('Units', { exact: true }).fill('5')
  await panel.getByLabel('Adjustment reason').fill('Delivery')
  await panel.getByRole('button', { name: 'Save adjustment' }).click()
  await expect(item).toContainText(initial + 5 + ' units')
  await expect(item).not.toContainText('Low stock')
  await expect(panel.getByText('Supplier · ' + supplierName)).toBeVisible()
  await item.click()
  await panel
    .getByRole('combobox', { name: 'Change', exact: true })
    .selectOption({ label: 'Remove units' })
  await panel.getByLabel('Units', { exact: true }).fill('1')
  await panel.getByLabel('Adjustment reason').fill('Broken bottle')
  await panel.getByRole('button', { name: 'Save adjustment' }).click()
  await expect(item).toContainText(initial + 4 + ' units')
  await panel.getByRole('button', { name: 'Expenses', exact: true }).click()
  const description = 'Internet ' + Date.now()
  await panel.getByLabel('Amount (PHP)').fill('540.25')
  await panel.getByLabel('Category').fill('Utilities')
  await panel.getByLabel('Description').fill(description)
  await panel.getByRole('button', { name: 'Record expense' }).click()
  const row = panel.locator('.entry').filter({ hasText: description })
  await expect(row).toContainText('₱540.25')
  await row.getByRole('button', { name: 'Void expense' }).click()
  await expect(row.getByRole('button', { name: 'Confirm void' })).toBeDisabled()
  await row.getByLabel('Void reason').fill('Duplicate invoice')
  await row.getByRole('button', { name: 'Confirm void' }).click()
  await expect(row).toContainText('Voided · Duplicate invoice')
  await expect(page).toHaveURL(/\/inventory\?tab=expenses$/)
  await page.reload()
  await expect(row).toContainText('Voided · Duplicate invoice')
  await panel.getByRole('button', { name: 'Stock', exact: true }).click()
  await expect(item).toContainText(initial + 4 + ' units')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await suppliers.click()
  await expect(page).toHaveURL(/inventory\?tab=suppliers$/)
  await page.reload()
  const supplierCard = panel.getByRole('article', { name: supplierName })
  await supplierCard.getByRole('button', { name: 'Edit' }).click()
  await supplierDialog.getByLabel('Contact person').fill('Lea')
  await supplierDialog.getByLabel('Reason').fill('New contact')
  await supplierDialog.getByRole('button', { name: 'Save supplier' }).click()
  await expect(supplierCard).toContainText('Lea')
  await supplierCard.getByRole('button', { name: 'Archive' }).click()
  await supplierDialog.getByLabel('Reason').fill('Paused deliveries')
  await supplierDialog.getByRole('button', { name: 'Archive supplier' }).click()
  await expect(supplierCard).toHaveCount(0)
  await panel.getByLabel('Supplier status').selectOption({ label: 'Archived' })
  await supplierCard.getByRole('button', { name: 'Restore' }).click()
  await supplierDialog.getByLabel('Reason').fill('Deliveries resumed')
  await supplierDialog.getByRole('button', { name: 'Restore supplier' }).click()
  await expect(supplierCard.getByRole('button', { name: 'Edit' })).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await page.getByLabel('Switch branch').selectOption({ label: 'Makati' })
  await expect(page.getByRole('heading', { name: 'Makati' })).toBeVisible()
  await panel.getByLabel('Search suppliers').fill(supplierName)
  await expect(panel.getByText('No matching suppliers.')).toBeVisible()
  await expect(supplierCard).toHaveCount(0)
  await panel.getByRole('button', { name: 'Stock', exact: true }).click()
  await expect(panel.getByText('ADJUSTMENT · Broken bottle')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Expenses', exact: true }).click()
  await expect(
    panel.getByRole('button', { name: 'Record expense' }),
  ).toBeVisible()
  await expect(row).toHaveCount(0)
})

test('owner compares periods and sees a branch expense in estimated profit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await signIn(page, 'owner')
  const name = 'Reports ' + Date.now()
  await page.getByRole('button', { name: 'Branches', exact: true }).click()
  await page.getByRole('button', { name: 'Create branch', exact: true }).click()
  await page.getByLabel('Branch name').fill(name)
  await page.getByLabel('Creation reason').fill('New location')
  await page
    .getByRole('dialog', { name: 'Create a branch' })
    .getByRole('button', { name: 'Create branch', exact: true })
    .click()
  await expect(page.getByText('Branch created.')).toBeVisible()
  await page.getByRole('button', { name: 'Stock & expenses' }).click()
  const panel = page.getByRole('region', { name: 'Stock & expenses' })
  await panel.getByRole('button', { name: 'Expenses', exact: true }).click()
  await panel.getByLabel('Amount (PHP)').fill('55')
  await panel.getByLabel('Category').fill('Transport')
  await panel.getByLabel('Description').fill('Delivery')
  await panel.getByRole('button', { name: 'Record expense' }).click()
  await expect(
    panel.locator('.entry').filter({ hasText: 'Delivery' }),
  ).toContainText('₱55.00')
  await page.getByRole('button', { name: 'Reports', exact: true }).click()
  const table = page.getByRole('table', { name: 'Branch comparison' })
  await expect(table.getByRole('row').filter({ hasText: name })).toContainText(
    '-₱55.00',
  )
  await expect(page.locator('.chart svg')).toHaveCount(2)
  await page.getByLabel('Report branch').selectOption({ label: name })
  await page.getByLabel('Fallback product cost (%)').fill('30')
  await expect(
    page.getByRole('button', { name: 'Export Excel' }),
  ).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Export PDF' })).toBeDisabled()
  for (const interval of ['weekly', 'monthly']) {
    await page.getByLabel('Interval').selectOption(interval)
    await page.getByRole('button', { name: 'Run report' }).click()
    await expect(
      page.getByText(new RegExp(interval + ' · As of')),
    ).toBeVisible()
    await expect(table.locator('tbody tr')).toHaveCount(1)
    await expect(
      page.getByRole('table', { name: 'Expenses by category' }),
    ).toContainText('₱55.00')
    await expect(page.locator('.chart svg')).toHaveCount(2)
  }
  const workbook = await downloadReports(page, 'overview')
  expect(workbook.worksheets).toHaveLength(9)
  expect(workbook.getWorksheet('Branches')?.rowCount).toBe(4)
  expect(workbook.getWorksheet('Branches')?.getCell('A4').value).toBe(name)
  expect(workbook.getWorksheet('Branches')?.getCell('G4').value).toBe(-55)
  expect(workbook.getWorksheet('Expenses')?.getCell('C4').value).toBe(55)
  expect(workbook.getWorksheet('Summary')?.getCell('B7').value).toBe('monthly')
  await page.getByRole('button', { name: 'Toggle theme' }).click()
  await page.getByText('Period breakdown').press('Enter')
  await expect(page.getByRole('table', { name: 'Trends' })).toContainText(
    '-₱55.00',
  )
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await page.context().setOffline(true)
  await expect(page.getByText('Offline · Waiting for connection')).toBeVisible()
  await page.context().setOffline(false)
  await expect(page.getByText('Offline · Waiting for connection')).toHaveCount(
    0,
  )
  await expect(page.getByText(/monthly · As of/)).toBeVisible()
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table).toContainText(name)
  await expect(page.getByLabel('Fallback product cost (%)')).toHaveValue('30')
  await page.getByRole('button', { name: 'Back to floor' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
})

test('owner enrolls a member who signs in, reserves and cancels on a tablet', async ({
  page,
  browser,
}) => {
  await signIn(page, 'owner')
  await page.getByLabel('Switch branch').selectOption({ label: 'Makati' })
  const tableName = 'Member ' + Date.now()
  await page.getByRole('button', { name: 'Add table' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Table name').fill(tableName)
  await modal.getByLabel('Reason', { exact: true }).fill('Reserved play')
  await modal.getByRole('button', { name: 'Save table' }).click()
  await expect(
    page.locator('.table-tile').filter({ hasText: tableName }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Users', exact: true }).click()
  await page.getByRole('button', { name: 'Customers', exact: true }).click()
  await page.getByRole('button', { name: 'Create customer account' }).click()
  const login = 'guest' + Date.now()
  const email = login + '@rackluno.test'
  await page.getByLabel('Customer email').fill(email)
  await page.getByLabel('New password').fill(process.env.DEMO_PASSWORD!)
  await page.getByLabel('Initial discount').fill('10')
  await page.getByLabel('Enrollment reason').fill('Member registration')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Customer account created.')).toBeVisible()
  const customerRow = page.getByRole('listitem').filter({ hasText: email })
  await expect(customerRow).toContainText('10% off table play')
  await customerRow.getByRole('button', { name: 'Change membership' }).click()
  await modal.getByLabel('New discount').fill('15')
  await modal.getByLabel('Change reason').fill('Member upgrade')
  await modal.getByRole('button', { name: 'Update discount' }).click()
  await expect(customerRow).toContainText('15% off table play')
  await page.getByRole('button', { name: 'Bookings', exact: true }).click()
  await page.getByRole('button', { name: 'New customer' }).click()
  const walkIn = 'walk' + Date.now() + '@rackluno.test'
  await modal.getByLabel('Customer email').fill(walkIn)
  await modal.getByLabel('New password').fill(crypto.randomUUID())
  await modal.getByLabel('Enrollment reason').fill('Walk-in')
  await modal.getByRole('button', { name: 'Create account' }).click()
  await expect(
    page.locator('select option:checked').filter({ hasText: walkIn }),
  ).toHaveCount(1)
  const guest = await browser.newPage({
    viewport: { width: 768, height: 1024 },
    hasTouch: true,
  })
  await signIn(guest, login)
  await guest.getByLabel('Switch branch').selectOption({ label: 'Makati' })
  await expect(guest.getByText('Membership · 15% off table play')).toBeVisible()
  await expect(guest.getByRole('heading', { name: 'Live floor' })).toHaveCount(
    0,
  )
  await guest.getByLabel('Booking table').selectOption({ label: tableName })
  const day = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  await guest.getByLabel('Start (Manila)').fill(day + 'T17:00')
  await guest.getByLabel('End (Manila)').fill(day + 'T18:00')
  await page.getByLabel('Booking table').selectOption({ label: tableName })
  await page.getByLabel('Start (Manila)').fill(day + 'T17:00')
  await page.getByLabel('End (Manila)').fill(day + 'T18:00')
  await expect(page.getByText('Available for the selected time')).toBeVisible()
  await guest.getByRole('button', { name: 'Reserve table' }).tap()
  await expect(guest.getByText('Table reserved.')).toBeVisible()
  await page.getByRole('button', { name: 'Reserve table' }).click()
  await expect(page.getByText(/Already reserved from/)).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Reserve table' }),
  ).toBeDisabled()
  await page.getByRole('button', { name: 'Refresh bookings' }).click()
  await expect(
    page.locator('article').filter({ hasText: email }),
  ).toContainText(tableName)
  await guest.getByLabel('Start (Manila)').fill(day + 'T17:30')
  await guest.getByLabel('End (Manila)').fill(day + 'T18:30')
  await expect(guest.getByText(/Already reserved from/)).toBeVisible()
  await expect(
    guest.getByRole('button', { name: 'Reserve table' }),
  ).toBeDisabled()
  await guest.getByRole('button', { name: /^Use / }).first().tap()
  await expect(guest.getByText('Available for the selected time')).toBeVisible()
  await expect(guest.getByLabel('Start (Manila)')).toHaveValue(day + 'T17:30')
  await guest.reload()
  await guest.getByRole('button', { name: 'Cancel booking' }).tap()
  await guest.getByLabel('Cancellation reason').fill('Schedule changed')
  await guest.getByRole('button', { name: 'Confirm cancellation' }).tap()
  await expect(guest.getByText('No reservations yet.')).toBeVisible()
  await guest.close()
  await page.getByRole('button', { name: 'Refresh bookings' }).click()
  await expect(page.locator('article').filter({ hasText: email })).toHaveCount(
    0,
  )
  await page
    .getByRole('combobox', { name: 'Customer', exact: true })
    .selectOption({ label: email })
  await page.getByLabel('Booking table').selectOption({ label: tableName })
  await page.getByRole('button', { name: 'Start member walk-in' }).click()
  await expect(
    page.locator('.table-tile').filter({ hasText: tableName }),
  ).toContainText('15% off play')
})

test('mobile floor filters, keyboard reset and password visibility', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Show password' }).click()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute(
    'type',
    'text',
  )
  await page.getByRole('button', { name: 'Hide password' }).click()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute(
    'type',
    'password',
  )
  await signIn(page, 'cashier')
  await page.getByLabel('Switch branch').selectOption({ label: 'Makati' })
  await expect(page.getByText(/^Connected/)).toBeVisible()
  await expect(page.getByText('Table occupancy', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toHaveCount(
    0,
  )
  const search = page.getByRole('searchbox', { name: 'Search tables' })
  await search.fill('premium')
  const tiles = page.locator('.table-tile')
  await expect(tiles.first()).toContainText('Premium')
  await expect(tiles.filter({ hasText: 'Standard' })).toHaveCount(0)
  await page.getByRole('button', { name: /^Available \d/ }).click()
  await expect(
    page.locator('.table-tile:not([data-state="Available"])'),
  ).toHaveCount(0)
  await search.fill('No such table')
  await page.getByRole('button', { name: 'Clear filters' }).press('Enter')
  await expect(search).toHaveValue('')
  await expect(tiles.filter({ hasText: 'Standard' }).first()).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
})

test('customer reserves an open calendar slot and cancellation restores it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, 'customer')
  await page.getByLabel('Switch branch').selectOption({ label: 'Pasig' })
  const date = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
  const show = async () => {
    await page.getByRole('button', { name: 'Calendar', exact: true }).click()
    await page.getByLabel('Calendar date').fill(date)
    await page.getByRole('button', { name: '12–18' }).click()
    await page
      .getByLabel('Filter calendar by table')
      .selectOption({ label: 'Table 02' })
  }
  await show()
  const open = page.getByRole('button', {
    name: 'Reserve Table 02 14:00 to 14:30',
  })
  await open.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Start (Manila)')).toHaveValue(date + 'T14:00')
  await dialog.getByLabel('End (Manila)').fill(date + 'T14:45')
  await dialog.getByRole('button', { name: 'Reserve table' }).click()
  await expect(page.getByText(/Table 02 reserved for/)).toBeVisible()
  await expect(open).toHaveCount(0)
  await expect(page.getByRole('button', { name: /12–18/ })).toContainText(
    '1 booking',
  )
  await expect(
    page.getByRole('button', { name: 'Reserve Table 02 14:45 to 15:00' }),
  ).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await page
    .getByRole('button', { name: 'Reserve Table 02 13:30 to 14:00' })
    .click()
  await expect(
    dialog.getByText('Available for the selected time'),
  ).toBeVisible()
  await dialog.getByLabel('End (Manila)').fill(date + 'T14:01')
  await expect(dialog.getByText(/Already reserved from/)).toBeVisible()
  await expect(
    dialog.getByRole('button', { name: 'Reserve table' }),
  ).toBeDisabled()
  await dialog.getByRole('button', { name: 'Use Table 01' }).click()
  await expect(
    dialog.getByRole('heading', { name: 'Reserve Table 01' }),
  ).toBeVisible()
  await expect(
    dialog.getByRole('button', { name: 'Reserve table' }),
  ).toBeEnabled()
  await dialog.getByRole('button', { name: 'Close reservation' }).click()
  await page.getByRole('button', { name: 'Bookings', exact: true }).click()
  const row = page.locator('article').filter({ hasText: 'Table 02' })
  await row.getByRole('button', { name: 'Cancel booking' }).click()
  await row.getByLabel('Cancellation reason').fill('Test complete')
  await row.getByRole('button', { name: 'Confirm cancellation' }).click()
  await expect(row).toHaveCount(0)
  await show()
  await expect(open).toBeVisible()
})

test('operator sees the walk-in estimate, warning and extended deadline after reload', async ({
  page,
}) => {
  await signIn(page, 'owner')
  await page.getByLabel('Switch branch').selectOption({ label: 'Makati' })
  const name = 'Timed ' + Date.now()
  await page.getByRole('button', { name: 'Add table' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Table name').fill(name)
  await modal.getByLabel('Reason', { exact: true }).fill('Walk-in test')
  await modal.getByRole('button', { name: 'Save table' }).click()
  const tile = page.locator('.table-tile').filter({ hasText: name })
  await tile.click()
  const duration = modal.getByLabel('Session duration')
  await duration.selectOption({ label: '1 hour' })
  await expect(modal).toContainText('₱200.00')
  await page.keyboard.press('Escape')
  await tile.click()
  await expect(duration).toHaveValue('0')
  await duration.selectOption({ label: 'Custom duration' })
  await modal.getByLabel('Minutes', { exact: true }).fill('0')
  await expect(modal.getByRole('button', { name: 'Start play' })).toBeDisabled()
  await modal.getByLabel('Minutes', { exact: true }).fill('5')
  await expect(modal).toContainText('₱16.67')
  await modal.getByRole('button', { name: 'Start play' }).click()
  await expect(tile).toContainText('Five minutes or less remaining')
  await tile.click()
  await modal.getByRole('button', { name: 'Extend time' }).click()
  await modal.getByLabel('Reason', { exact: true }).fill('Requested by players')
  await modal.getByRole('button', { name: 'Confirm extension' }).click()
  await expect(tile).not.toContainText('Five minutes or less remaining')
  await page.reload()
  await expect(tile).toContainText(/00:3[45]:\d{2} left/)
  await page.getByRole('button', { name: 'Calendar', exact: true }).click()
  await page
    .getByLabel('Filter calendar by table')
    .selectOption({ label: name })
  await expect(
    page.getByRole('columnheader').filter({ hasText: name }),
  ).toContainText('Walk-in')
})

test('cashier sells from POS and sends a separate cart to a table', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await signIn(page, 'cashier')
  await page.getByLabel('Switch branch').selectOption({ label: 'Makati' })
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click()
  const tile = page.locator('.table-tile[data-state="Available"]').first()
  await expect(page.getByRole('heading', { name: 'Makati' })).toBeVisible()
  await expect(page.getByText(/^Connected/)).toBeVisible()
  await tile.click()
  const name = await page.locator('#floor-title').innerText()
  await click('Start play')
  await expect(page.getByRole('dialog')).toBeHidden()
  await click('POS')
  await expect(page).toHaveURL(/\/pos$/)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Makati' })).toBeVisible()
  await click('Open a shift to sell')
  await page.getByLabel('Opening cash (PHP)').fill('0')
  await click('Open shift')
  await expect(page.getByRole('dialog')).toContainText('Shift opened.')
  await click('Close register')
  await page.getByLabel('Search products').fill('tea')
  await click('Add Iced tea')
  await click('Increase Iced tea')
  const cash = page.getByLabel('Cash received', { exact: true })
  await cash.fill('100')
  await expect(page.locator('.payment .change')).toContainText('₱30.00')
  await page.getByLabel('GCash', { exact: true }).fill('20')
  await click('Exact cash')
  await expect(cash).toHaveValue('50.00')
  await cash.fill('49.99')
  await expect(page.locator('.payment .balance')).toContainText('₱0.01')
  await expect(
    page.getByRole('button', { name: 'Settle ₱70.00' }),
  ).toBeDisabled()
  await cash.fill('100')
  await expect(page.locator('.payment .change')).toContainText('₱50.00')
  await click('Settle ₱70.00')
  const receipt = page.getByRole('dialog')
  await expect(receipt).toContainText('Counter sale')
  await expect(
    receipt.locator('.ledger-row').filter({ hasText: /^Cash · Manual/ }),
  ).toContainText('₱50.00')
  await expect(receipt).not.toContainText('Play ·')
  const counterId = (await receipt.getByText(/^Receipt /).innerText()).slice(
    'Receipt '.length,
  )
  await click('Close register')
  await page.getByLabel('Sale for').selectOption({ label: name + ' · Playing' })
  await click('Add Iced tea')
  await page.getByLabel('Search products').clear()
  await click('Add Bottled water')
  await click('Add to bill')
  await expect(page.locator('aside')).toContainText('Iced tea · 1')
  await expect(page.locator('aside')).toContainText('Bottled water · 1')
  await click('Floor')
  await page
    .locator('.table-tile')
    .filter({ has: page.getByText(name, { exact: true }) })
    .click()
  await click('Stop play')
  await receipt.getByLabel('Reason', { exact: true }).fill('Finished')
  await click('Confirm stop')
  await expect(receipt).toBeHidden()
  await click('POS')
  await page
    .getByLabel('Sale for')
    .selectOption({ label: name + ' · Awaiting settlement' })
  await click('Exact cash')
  await page.getByRole('button', { name: /Settle ₱/ }).click()
  await expect(receipt).toContainText('Play ·')
  await click('Close register')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await click('Sales history')
  await expect(page).toHaveURL(/\/sales$/)
  await page.reload()
  const history = page.getByRole('region', { name: 'Sales history' })
  await expect(history).toContainText('Your receipts')
  await history.getByLabel('Find a sale').fill(counterId)
  await history.getByLabel('Sale type').selectOption('counter')
  await click('Search')
  const result = history.getByRole('button').filter({ hasText: counterId })
  await expect(result).toContainText('Cash + GCash')
  await page.route('**/pos/receipts/' + counterId, (route) => route.abort(), {
    times: 1,
  })
  await result.click()
  await expect(receipt.getByRole('alert')).toContainText('Could not load')
  await receipt.getByRole('button', { name: 'Retry' }).click()
  await expect(receipt).toContainText('Counter sale')
  await expect(receipt).toContainText('Iced tea')
  await expect(receipt).not.toContainText('Record full refund')
  await click('Close receipt')
})

test('owner creates a staff account and grants a second branch from Users', async ({
  page,
}) => {
  await signIn(page, 'owner')
  await page.getByRole('button', { name: 'Users', exact: true }).click()
  await expect(page).toHaveURL(/\/users$/)
  const email = 'team' + Date.now() + '@rackluno.test'
  await page.getByRole('button', { name: 'Create staff account' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Email address').fill(email)
  await modal.getByLabel(/Password/).fill(crypto.randomUUID())
  await modal
    .getByRole('combobox', { name: 'Branch', exact: true })
    .selectOption({ label: 'Makati' })
  await modal.getByLabel('Reason').fill('New hire')
  await modal.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Staff account created.')).toBeVisible()
  await page.getByLabel('Find a user').fill(email)
  const row = page.getByRole('listitem').filter({ hasText: email })
  await expect(row).toContainText('Makati')
  await row.getByRole('button', { name: 'Grant access' }).click()
  await modal
    .getByRole('combobox', { name: 'Branch', exact: true })
    .selectOption({ label: 'Pasig' })
  await modal.getByLabel('Reason').fill('Cover weekend shift')
  await modal.getByRole('button', { name: 'Grant access' }).click()
  await expect(row).toContainText('Pasig')
  await page.reload()
  await page
    .getByRole('combobox', { name: 'Role', exact: true })
    .selectOption('STAFF')
  await expect(row).toContainText('Makati')
  await expect(row).toContainText('Pasig')
  await row.getByRole('button', { name: 'Roles & permissions' }).click()
  await modal
    .getByRole('combobox', { name: 'Employee role' })
    .selectOption('CASHIER')
  const products = modal.getByLabel('Manage products')
  await expect(products).not.toBeChecked()
  await products.check()
  await expect(modal.getByLabel('Manage voids')).not.toBeChecked()
  await modal.getByLabel('View business reports').check()
  await modal.getByLabel('View audit logs').check()
  await modal.getByLabel('Pasig', { exact: true }).uncheck()
  await modal.getByLabel('Reason').fill('New duties')
  await modal.getByRole('button', { name: 'Save access' }).click()
  await expect(modal).toBeHidden()
  await page
    .getByRole('combobox', { name: 'Role', exact: true })
    .selectOption('CASHIER')
  await expect(row).toContainText('Cashier')
  await expect(row).not.toContainText('Pasig')
  await row.getByRole('button', { name: 'Roles & permissions' }).click()
  await expect(products).toBeChecked()
  await expect(modal.getByLabel('View business reports')).toBeChecked()
  await expect(modal.getByLabel('View audit logs')).toBeChecked()
  await modal.getByLabel('Run sessions').uncheck()
  await expect(products).toBeChecked()
  await expect(modal.getByLabel('Manage voids')).toBeDisabled()
  await modal.getByRole('button', { name: 'Restore role defaults' }).click()
  await expect(products).not.toBeChecked()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await row.getByRole('button', { name: 'Deactivate' }).click()
  await expect(
    modal.getByRole('button', { name: 'Deactivate account' }),
  ).toBeDisabled()
  await modal.getByLabel('Reason').fill('Leave of absence')
  // A shift opened after the owner loaded the directory.
  await page.route(
    '**/users/status',
    (route) => route.fulfill({ status: 409 }),
    { times: 1 },
  )
  await page.route(
    '**/businesses/*/users',
    async (route) => {
      const response = await route.fetch()
      const users = await response.json()
      const employee = users.find((u: { email: string }) => u.email === email)
      employee.openShiftBranchIds = employee.branchIds
      await route.fulfill({ response, json: users })
    },
    { times: 1 },
  )
  await modal.getByRole('button', { name: 'Deactivate account' }).click()
  await expect(modal.getByRole('alert')).toContainText('open at Makati')
  await expect(
    modal.getByRole('button', { name: 'Deactivate account' }),
  ).toHaveCount(0)
  await modal.getByRole('button', { name: 'Check shifts again' }).click()
  await expect(modal.getByLabel('Reason')).toHaveValue('Leave of absence')
  await modal.getByRole('button', { name: 'Deactivate account' }).click()
  await expect(row).toContainText('Inactive')
  const status = page.getByRole('combobox', { name: 'Account status' })
  await status.selectOption('inactive')
  await row.getByRole('button', { name: 'Activate', exact: true }).click()
  await modal.getByLabel('Reason').fill('Back from leave')
  await modal.getByRole('button', { name: 'Activate account' }).click()
  await expect(page.getByText('Account activated.')).toBeVisible()
  await status.selectOption('active')
  await expect(row).toContainText('Makati')
  await expect(row).toContainText('Cashier')
  await page.getByRole('button', { name: 'Audit log', exact: true }).click()
  await expect(page).toHaveURL(/\/audit$/)
  const audit = page.getByRole('region', { name: 'Audit log' })
  await audit
    .getByRole('combobox', { name: 'Branch', exact: true })
    .selectOption('global')
  await audit.getByLabel('Actor email').fill('owner@')
  await audit.getByLabel('Action', { exact: true }).fill('account_activated')
  await audit.getByLabel('Reason or ID').fill('Back from leave')
  await audit.getByRole('button', { name: 'Apply filters' }).click()
  await expect(audit.getByRole('status')).toContainText('1 event ·')
  const event = audit
    .locator('summary')
    .filter({ hasText: 'Back from leave' })
    .first()
  await expect(event).toContainText('Business-wide')
  await event.press('Enter')
  await expect(audit.getByText('Event ID').first()).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await audit.getByLabel('Reason or ID').fill(crypto.randomUUID())
  await audit.getByRole('button', { name: 'Apply filters' }).click()
  await expect(audit.getByText(/No matching activity/)).toBeVisible()
  await audit.getByRole('button', { name: 'Clear filters' }).click()
  await expect(audit.locator('summary').first()).toBeVisible()
})

async function arrangeRoom(page: Page, branch: string) {
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  const save = async () => {
    await modal.getByLabel('Reason').fill('Open upper deck')
    await click('Save changes')
    await expect(modal).toBeHidden()
  }
  await click('Floor')
  await click('Manage tables')
  await expect(page).toHaveURL(/\/tables$/)
  await click('Categories')
  await click('Add category')
  await modal.getByLabel('Category name').fill('Tournament')
  await modal.getByLabel('Default hourly rate').fill('350')
  await save()
  await click('Tables')
  await click('Add table')
  await modal.getByLabel('Table name').fill('Tournament one')
  await modal.getByLabel('Room or floor').fill('Upper deck')
  await expect(modal.getByLabel('Hourly rate')).toHaveValue('350.00')
  await save()
  await click('Billing rules')
  await expect(page).toHaveURL(/\/billing$/)
  await click('Edit billing rules')
  await modal.getByLabel('Billing increment').selectOption('MINUTE')
  await modal.getByLabel('Minimum charge (PHP)').fill('20')
  await modal.getByLabel('Grace period (minutes)').fill('5')
  await modal.getByLabel('Continue timed play into overtime').check()
  await modal.getByLabel('Overtime hourly rate (PHP)').fill('120')
  await modal.getByRole('button', { name: 'Add package', exact: true }).click()
  await modal.getByLabel('Package name').fill('One hour')
  await modal.getByLabel('Package minutes').fill('60')
  await modal.getByLabel('Package price (PHP)').fill('90')
  await modal.getByLabel('Enable happy hour').check()
  await modal.getByLabel('Happy hour rate (PHP/hour)').fill('100')
  await modal.getByLabel('Reason').fill('Launch rates')
  await click('Save billing rules')
  await expect(modal).toBeHidden()
  await page.getByLabel('Switch branch').selectOption({ label: 'Makati' })
  await page.reload()
  await expect(page.getByText('One hour · 60 minutes · ₱90.00')).toBeVisible()
  await page.getByLabel('Switch branch').selectOption({ label: branch })
  await click('Floor')
  await click('Manage tables')
  await click('Floor plan')
  const piece = page.locator('.piece').filter({ hasText: 'Tournament one' })
  await expect(piece).toBeVisible()
  const box = (await piece.boundingBox())!
  await page.mouse.move(box.x + 70, box.y + 70)
  await page.mouse.down()
  await page.mouse.move(box.x + 220, box.y + 150, { steps: 5 })
  await page.mouse.up()
  await expect(page.getByLabel('Horizontal')).toHaveValue('155')
  await click('Rotate 90°')
  await page.getByLabel('Layout reason').fill('Match room')
  await click('Save position')
  await expect(page.getByText('Position saved.')).toBeVisible()
  await page.reload()
  await page.getByLabel('Switch branch').selectOption({ label: branch })
  await click('Floor plan')
  await piece.click()
  await expect(page.getByLabel('Vertical')).toHaveValue('85')
  await expect(page.getByLabel('Rotation')).toHaveValue('90')
  await click('Back to floor')
  await click('Floor plan')
  await piece.click()
  await expect(modal).toBeVisible()
  await modal
    .getByRole('combobox', { name: 'Pricing', exact: true })
    .selectOption('One hour')
  await expect(modal).toContainText('₱90.00')
  await click('Start play')
  await expect(modal).toBeHidden()
  await piece.click()
  await expect(modal).toContainText('Continues into overtime')
  await click('Stop play')
  await modal.getByLabel('Reason', { exact: true }).fill('Finished package')
  await click('Confirm stop')
  await expect(modal).toBeHidden()
  await piece.click()
  await expect(modal).toContainText('₱90.00')
  await modal.getByRole('button', { name: 'Close', exact: true }).click()
  await click('Billing rules')
  await click('Edit billing rules')
  await modal.getByLabel('Billing increment').selectOption('SECOND')
  await modal.getByLabel('Minimum charge (PHP)').fill('0')
  await modal.getByLabel('Grace period (minutes)').fill('0')
  await modal.getByLabel('Continue timed play into overtime').uncheck()
  await modal.getByLabel('Overtime hourly rate (PHP)').fill('0')
  await modal.getByRole('button', { name: 'Remove package' }).click()
  await modal.getByLabel('Enable happy hour').uncheck()
  await modal.getByLabel('Reason').fill('End launch rates')
  await click('Save billing rules')
  await expect(modal).toBeHidden()

  await click('Floor')
  await click('Manage tables')
  await click('Add table')
  await modal.getByLabel('Table name').fill('Tournament two')
  await modal.getByLabel('Room or floor').fill('Lower deck')
  await save()
  await click('Back to floor')
  const room = page.getByLabel('Filter by room')
  await room.selectOption('Lower deck')
  await expect(page.locator('.table-tile')).toHaveCount(1)
  await expect(page.locator('.table-tile')).toContainText('Tournament two')
  await room.selectOption({ label: 'All rooms' })
  await expect(page.locator('.table-tile')).toHaveCount(2)
}

async function verifyTableLimit(page: Page) {
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  for (const name of ['Main', 'Annex']) {
    await button('Branches').click()
    await button('Create branch').click()
    await dialog.getByLabel('Branch name').fill(name)
    await dialog.getByLabel('Creation reason').fill('Capacity test')
    await dialog
      .getByRole('button', { name: 'Create branch', exact: true })
      .click()
    await expect(dialog).toBeHidden()
  }
  await button('Floor').click()
  await page.getByLabel('Switch branch').selectOption({ label: 'Annex' })
  await button('Add table').click()
  await dialog.getByLabel('Table name').fill('Only table')
  await dialog.getByLabel('Hourly rate').fill('200')
  await dialog.getByLabel('Reason', { exact: true }).fill('Initial table')
  await button('Save table').click()
  await expect(dialog).toBeHidden()
  await expect(button('Add table')).toBeDisabled()
  await page.getByLabel('Switch branch').selectOption({ label: 'Main' })
  await expect(page.getByText(/^Connected.*0 of 0/)).toBeVisible()
  await expect(
    page.getByText(/Table limit reached across all branches/),
  ).toBeVisible()
  await expect(button('Add table')).toBeDisabled()
  await page.getByLabel('Switch branch').selectOption({ label: 'Annex' })
  await button('Manage tables').click()
  await expect(button('Archive')).toBeEnabled()
  await expect(button('Add table')).toBeDisabled()
  await button('Archive').click()
  await dialog.getByLabel('Reason').fill('Free capacity')
  await button('Save changes').click()
  await expect(button('Add table')).toBeEnabled()
}

test('platform owner onboards a tenant and records a subscription payment', async ({
  page,
}) => {
  await page.goto('/platform')
  await expect(page).toHaveURL(/sign-in/)
  await page.getByLabel('Email address').fill('platform@rackluno.test')
  await page
    .getByLabel('Password', { exact: true })
    .fill(process.env.DEMO_PASSWORD!)
  // The full suite can reach the API's 15 logins per minute on loopback.
  test.setTimeout(105000)
  const login = async () => {
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/auth/login') && r.request().method() === 'POST',
    )
    await page.getByRole('button', { name: 'Sign in' }).click()
    return response
  }
  let response = await login()
  if (response.status() === 429) {
    const seconds = Number(response.headers()['retry-after'] ?? 60)
    await new Promise((resolve) => setTimeout(resolve, (seconds + 1) * 1000))
    response = await login()
  }
  expect(response.status()).toBe(200)
  await expect(page).toHaveURL(/platform$/)
  const navigation = page.getByRole('navigation', { name: 'Platform' })
  await expect(navigation).toHaveCSS('flex-direction', 'column')
  await expect(
    navigation.getByRole('button', { name: 'Tenants' }),
  ).toHaveAttribute('aria-current', 'page')
  const dialog = page.getByRole('dialog')
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click()
  async function confirm(name: string) {
    await dialog.getByLabel('Reason').fill('Browser verification')
    await dialog.getByRole('button', { name, exact: true }).click()
    await expect(dialog).toBeHidden()
  }
  await click('Monitoring')
  const health = page.getByRole('region', { name: 'Service health' })
  await expect(health.getByText('Ready', { exact: true })).toBeVisible()
  const reported = page.waitForResponse(
    (r) =>
      r.url().endsWith('/monitoring/browser') &&
      r.request().method() === 'POST',
  )
  await page.evaluate(() =>
    window.dispatchEvent(
      new ErrorEvent('error', { message: 'private-marker' }),
    ),
  )
  const report = await reported
  expect(report.status()).toBe(204)
  expect(report.request().postDataJSON()).toEqual({
    kind: 'Browser error',
    portal: 'Platform',
  })
  await click('Refresh monitoring')
  await expect(health.getByText('Browser · Browser error')).toBeVisible()
  await expect(health).not.toContainText('private-marker')
  const desktop = page.viewportSize()!
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(health.getByText('Browser · Browser error')).toBeVisible()
  expect(await health.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await page.route('**/platform/monitoring', (route) => route.abort(), {
    times: 1,
  })
  await click('Refresh monitoring')
  await expect(health.getByRole('alert')).toContainText('stale')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(health.getByText('Ready', { exact: true })).toBeVisible()
  await page.setViewportSize(desktop)
  const name = 'Demo tenant ' + Date.now()
  await click('Plans')
  await click('Create plan')
  await dialog.getByLabel('Plan name').fill(name)
  await dialog.getByLabel('Monthly price').fill('890.25')
  await dialog.getByLabel('Yearly list price').fill('10000')
  await dialog.getByLabel('Yearly discount').fill('10')
  await dialog.getByLabel('Inventory').uncheck()
  await dialog.getByLabel('Branch limit').fill('2')
  await dialog.getByLabel('Table limit').fill('1')
  await confirm('Save plan')
  await click('Edit ' + name)
  await expect(dialog.getByLabel('Inventory')).not.toBeChecked()
  await dialog.getByLabel('Yearly discount').fill('20')
  await confirm('Save plan')
  await click('Tenants')
  await click('Create tenant')
  await dialog.getByLabel('Business name').fill(name)
  const email = crypto.randomUUID() + '@rackluno.test'
  const password = crypto.randomUUID()
  await dialog.getByLabel('New owner email').fill(email)
  await dialog.getByLabel('Owner password').fill(password)
  await confirm('Create tenant')
  await expect(page.getByRole('heading', { name })).toBeVisible()
  const tenant = await page.context().browser()!.newPage()
  await tenant.goto(new URL('/sign-in', page.url()).href)
  await tenant.getByLabel('Email address').fill(email)
  await tenant.getByLabel('Password', { exact: true }).fill(password)
  await tenant.getByRole('button', { name: 'Sign in' }).click()
  await expect(
    tenant.getByRole('heading', { name: 'Subscription required' }),
  ).toBeVisible()
  await expect(
    tenant.getByRole('navigation', { name: 'Workspace' }),
  ).toHaveCount(0)
  await expect(
    tenant.getByRole('button', { name: 'Request invoice' }),
  ).toBeVisible()
  await click('Edit subscription')
  await dialog.getByLabel('Payment grace period').fill('3')
  await dialog.getByLabel('Subscription plan').selectOption({ label: name })
  await dialog.getByLabel('Billing cycle').selectOption('YEARLY')
  await expect(dialog).toContainText('₱8,000.00')
  await confirm('Save subscription')
  await click('Issue invoice')
  await confirm('Issue invoice')
  await expect(page.getByText(/₱8,000.00 .*YEARLY/)).toBeVisible()
  await click('Record payment')
  await confirm('Record payment')
  await expect(page.getByText('PAID', { exact: true })).toBeVisible()
  await tenant.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(
    tenant.getByRole('navigation', { name: 'Workspace' }),
  ).toBeVisible()
  await verifyTableLimit(tenant)
  await tenant
    .getByRole('button', { name: 'Subscription', exact: true })
    .click()
  await expect(tenant.getByText(/3 payment grace days/)).toBeVisible()
  await tenant.getByRole('button', { name: 'Request invoice' }).click()
  await expect(tenant.getByText(/An invoice is open/)).toBeVisible()
  await tenant.getByLabel('Payment method').selectOption('Maya')
  await tenant.getByLabel('Reference number').fill(crypto.randomUUID())
  await tenant.getByLabel('Payment screenshot').setInputFiles({
    name: 'proof.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await tenant
    .getByRole('button', { name: 'Submit payment for review' })
    .click()
  await expect(tenant.getByText('Awaiting payment review')).toBeVisible()
  await tenant.close()
  await click('Invoices')
  await click('Refresh billing')
  await page.getByLabel('Find invoice').fill(name)
  await page.getByLabel('Invoice status').selectOption('PENDING')
  await expect(page.getByRole('button').filter({ hasText: name })).toBeVisible()
  await page.getByLabel('Invoice status').selectOption('PAID')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(navigation).toHaveCSS('flex-direction', 'row')
  await expect(
    navigation.getByRole('button', { name: 'Invoices' }),
  ).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('PAID', { exact: true })).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await page.getByRole('button').filter({ hasText: name }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await expect(
    page.locator('[id^="invoice-"]').filter({ hasText: 'PAID' }),
  ).toBeFocused()
  await page.reload()
  await page.getByLabel('Find tenant').fill(name)
  await expect(page.getByText('PAID', { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await click('Review payment')
  const review = page.getByRole('dialog', { name: 'Payment review' })
  await expect(review.getByAltText('Payment screenshot')).toBeVisible()
  await review.getByLabel('Review reason').fill('Verified receipt')
  await expect(
    review.getByRole('button', { name: 'Approve payment' }),
  ).toBeDisabled()
  await review.getByRole('checkbox').check()
  await review.getByRole('button', { name: 'Approve payment' }).click()
  await expect(review).toBeHidden()
  await expect(page.getByText('PAID', { exact: true })).toHaveCount(2)
  await click('Audit log')
  const log = page.getByRole('region', { name: 'Audit log' })
  await log
    .getByRole('combobox', { name: 'Tenant', exact: true })
    .selectOption({ label: name })
  await log.getByLabel('Action', { exact: true }).fill('Approved proof')
  await click('Apply filters')
  await expect(log.locator('summary')).toHaveCount(1)
  await expect(log.locator('summary')).toContainText('Verified receipt')
  await expect(log.locator('summary')).toContainText(name)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
})
async function manageProduct(page: Page) {
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click()
  const modal = page.getByRole('dialog')
  const name = 'House lemonade ' + Date.now()
  const card = page.getByRole('article', { name })
  await click('Products')
  await expect(page).toHaveURL(/\/products$/)
  await click('Add product')
  await modal.getByLabel('Product name').fill(name)
  await modal.getByLabel('Category').fill('Drinks')
  await modal.getByLabel('Unit price (PHP)').fill('60.25')
  await modal.getByLabel('Unit purchase cost (PHP)').fill('20.25')
  await expect(modal.getByRole('status')).toContainText('₱40.00')
  await modal.getByLabel('Opening stock').fill('8')
  await expect(modal.locator('input[type=file]')).toHaveCount(0)
  await expect(modal.getByRole('radio', { name: 'Auto' })).toBeChecked()
  await expect(
    modal
      .locator('.thumbnails label')
      .filter({ hasText: 'Auto' })
      .locator('[data-art="drink"]'),
  ).toBeVisible()
  await modal.getByRole('radio', { name: 'Food' }).check()
  await click('Save product')
  await expect(card).toContainText('8 available')
  await expect(card).toContainText('Cost ₱20.25 per unit')
  await expect(card.locator('[data-art="food"]')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(
    page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).resolves.toBe(true)
  await card.getByRole('button', { name: 'Edit' }).click()
  await expect(modal.getByRole('radio', { name: 'Food' })).toBeChecked()
  await modal.getByRole('radio', { name: 'Food' }).press('ArrowRight')
  await expect(modal.getByRole('radio', { name: 'Drinks' })).toBeChecked()
  await expect(modal.getByLabel('Unit purchase cost (PHP)')).toHaveValue(
    '20.25',
  )
  await modal.getByLabel('Unit purchase cost (PHP)').fill('0')
  await modal.getByLabel('Unit price (PHP)').fill('65')
  await modal.getByLabel('Reason').fill('New menu')
  await click('Save product')
  await expect(card).toContainText('₱65.00')
  await expect(card).toContainText('Cost ₱0.00 per unit')
  await click('POS')
  await expect(
    page.getByRole('heading', { name: 'Point of sale' }),
  ).toBeVisible()
  await page.getByRole('combobox', { name: 'Category' }).selectOption('Drinks')
  const sale = page.getByRole('button', { name: 'Add ' + name, exact: true })
  await expect(sale.locator('[data-art="drink"]')).toBeVisible()
  await click('Products')
  await card.getByRole('button', { name: 'Archive' }).click()
  await modal.getByLabel('Reason').fill('Season ended')
  await click('Archive product')
  await expect(page.getByText('Product archived.')).toBeVisible()
  await page.getByRole('button', { name: /^Archived/ }).click()
  await card.getByRole('button', { name: 'Restore' }).click()
  await modal.getByLabel('Reason').fill('Season restarted')
  await click('Restore product')
  await expect(card.getByRole('button', { name: 'Edit' })).toBeVisible()
}
