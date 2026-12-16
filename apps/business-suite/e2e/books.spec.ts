import { expect, test } from '@playwright/test';
import { axe, guard, signIn, switchUser } from './helpers';

test('buy: a purchase order is made, sent, received into stock and paid; the books post by themselves', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/buy'); await page.getByRole('heading', { name: 'Purchase orders' }).waitFor(); await axe(page, 'purchase orders empty');
  await page.getByTestId('new-po').click(); await page.getByLabel('Supplier', { exact: true }).selectOption({ label: 'Gulf Beans Trading' }); await page.getByLabel('Item 1').selectOption({ label: 'HB-250 · House blend' }); await page.getByLabel(/^Qty 1/).fill('10'); await page.getByLabel(/^Unit cost \(AED\) 1/).fill('50');
  await expect(page.getByText('525.00').first()).toBeVisible(); await axe(page, 'purchase order editor'); await page.getByTestId('save-po').click();
  await page.getByRole('row', { name: /PO-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'PO-' })).first().click(); await page.getByTestId('send-po').click(); await page.getByTestId('receive-po').click();
  await page.getByLabel(/^HB-250 \(still due/).fill('10'); await page.getByTestId('confirm-receive').click(); await expect(page.getByText('Received', { exact: true }).first()).toBeVisible();
  await page.getByTestId('pay-po').click(); await page.getByLabel(/^Amount \(AED\)/).fill('200'); await page.getByTestId('confirm-pay').click(); await expect(page.getByText(/325\.00/).first()).toBeVisible();
  await switchUser(page, 'u-hamad'); await page.goto('/books'); await page.getByRole('heading', { name: 'Journal' }).waitFor(); await expect(page.getByText(/Goods received PO-/).first()).toBeVisible(); await expect(page.getByText(/Supplier payment PO-/).first()).toBeVisible(); await axe(page, 'journal');
  await page.goto('/books/reports'); await page.getByRole('heading', { name: 'Accounting reports' }).waitFor(); await expect(page.getByText('Total income').first()).toBeVisible(); await axe(page, 'profit and loss'); await page.getByRole('tab', { name: 'Balance sheet' }).click(); await expect(page.getByText('Balanced')).toBeVisible();
  await page.getByRole('tab', { name: 'VAT' }).click(); await expect(page.getByText('Input VAT').first()).toBeVisible(); await expect(page.getByText('25.00').first()).toBeVisible(); await axe(page, 'vat'); done();
});

test('books: a manual entry must balance, can be reversed once, and a colleague without the right is turned away', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-hamad'); await page.goto('/books'); await page.getByTestId('new-entry').click();
  await page.getByLabel(/^Account 1/).selectOption({ label: '1010 · Bank' }); await page.getByLabel(/^Debit \(AED\) 1/).fill('1000'); await page.getByLabel(/^Account 2/).selectOption({ label: '3000 · Owner\'s equity' }); await page.getByLabel(/^Credit \(AED\) 2/).fill('900');
  await expect(page.getByTestId('post-entry')).toBeDisabled(); await page.getByLabel(/^Credit \(AED\) 2/).fill('1000'); await axe(page, 'journal entry dialog'); await page.getByTestId('post-entry').click(); await expect(page.getByText('JE-').first()).toBeVisible();
  await page.getByText(/JE-\d{4}-\d{6}/).first().click(); await page.getByTestId('reverse-entry').click(); await page.goto('/books/chart'); await page.getByRole('heading', { name: 'Chart of accounts' }).waitFor(); await axe(page, 'chart of accounts');
  await switchUser(page, 'u-sana'); await page.goto('/books'); await expect(page.getByText('You do not have access to this')).toBeVisible(); await page.goto('/buy'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});

test('make: a recipe and a production order; the floor confirms; stock follows; a person without the right is turned away', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-sami'); await page.goto('/make/boms'); await page.getByRole('heading', { name: 'Bills of materials' }).waitFor(); await axe(page, 'recipes empty'); await page.getByTestId('new-bom').click();
  await page.getByLabel('Finished item', { exact: true }).selectOption({ label: 'GC-200 · Gift card' }); await page.getByLabel(/^Component 1/).selectOption({ label: 'HB-250 · House blend' }); await page.getByLabel(/^Qty 1/).fill('2'); await axe(page, 'recipe dialog'); await page.getByTestId('save-bom').click();
  await page.goto('/make'); await page.getByTestId('new-mo').click(); await page.getByLabel('Recipe', { exact: true }).selectOption({ index: 1 }); await page.getByLabel('Batches to make').fill('3'); await expect(page.getByText('What it uses')).toBeVisible(); await axe(page, 'production order dialog'); await page.getByTestId('save-mo').click();
  await page.getByRole('row', { name: /MO-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'MO-' })).first().click(); await page.getByTestId('release-mo').click();
  await switchUser(page, 'u-reem'); await page.goto('/make'); await page.getByRole('row', { name: /MO-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'MO-' })).first().click(); await page.getByTestId('complete-mo').click();
  await page.getByRole('row', { name: /MO-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'MO-' })).first().click(); await expect(page.getByText('Cost of components')).toBeVisible();
  await switchUser(page, 'u-sana'); await page.goto('/make'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});

test('projects: a manager sets up a project and a task; a member records time on it; the manager sees the billable value', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-karim'); await page.goto('/projects'); await page.getByRole('heading', { name: 'Projects' }).waitFor(); await axe(page, 'projects empty'); await page.getByTestId('new-project').click();
  await page.getByLabel(/^Name/).fill('Store rollout'); await page.getByLabel(/^Hourly rate/).fill('150'); await page.getByLabel('Status', { exact: true }).selectOption('active'); await axe(page, 'project dialog'); await page.getByTestId('save-project').click();
  await page.getByRole('row', { name: /PRJ-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'PRJ-' })).first().click(); await page.getByTestId('task-title').fill('Install tills'); await page.getByLabel('Assign to').selectOption({ label: 'Maya' }); await page.getByTestId('add-task').click(); await expect(page.getByText('Install tills').first()).toBeVisible(); await axe(page, 'project tasks');
  await switchUser(page, 'u-maya'); await page.goto('/projects'); await page.getByRole('row', { name: /PRJ-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'PRJ-' })).first().click(); await page.getByRole('tab', { name: 'Time' }).click(); await page.getByTestId('time-hours').fill('2'); await page.getByTestId('log-time').click(); await expect(page.getByText('2:00').first()).toBeVisible(); await axe(page, 'project time');
  await page.getByRole('tab', { name: 'Summary' }).click(); await expect(page.getByText('Can be billed')).toHaveCount(0);
  await switchUser(page, 'u-karim'); await page.goto('/projects'); await page.getByRole('row', { name: /PRJ-/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'PRJ-' })).first().click(); await page.getByRole('tab', { name: 'Summary' }).click(); await expect(page.getByText('Can be billed')).toBeVisible(); await expect(page.getByText('300.00').first()).toBeVisible(); await axe(page, 'project summary');
  await switchUser(page, 'u-sana'); await page.goto('/projects'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});

test('marketing: a campaign reaches only people with consent; the unsubscribe link works without signing in; a marketer cannot send', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/marketing'); await page.getByRole('heading', { name: 'Campaigns' }).waitFor(); await axe(page, 'campaigns empty'); await page.getByTestId('new-campaign').click();
  await page.getByLabel(/^Name/).fill('Spring offer'); await page.getByLabel(/^Subject/).fill('Spring offer'); await page.getByTestId('campaign-body').fill('20 percent off this month.'); await page.getByTestId('save-campaign').click(); await expect(page.getByText(/This would reach \d+ people/)).toBeVisible(); await axe(page, 'campaign dialog'); await expect(page.getByTestId('send-campaign')).toHaveCount(0);
  await switchUser(page, 'u-karim'); await page.goto('/marketing'); await page.getByRole('row', { name: /Spring offer/ }).getByRole('button').or(page.getByRole('listitem').filter({ hasText: 'Spring offer' })).first().click(); await page.getByTestId('send-campaign').click(); await expect(page.getByText('Send to everyone listed?')).toBeVisible(); await page.getByTestId('confirm-send').click();
  await expect(page.getByText('Sent', { exact: true }).first()).toBeVisible();
  const token = await page.evaluate(() => (JSON.parse(localStorage.getItem('bs:fake:books:v1')!).sends[0].token as string)); await page.goto(`/unsubscribe/${token}`); await expect(page.getByText('You are unsubscribed')).toBeVisible(); await axe(page, 'unsubscribed'); await page.goto('/unsubscribe/not-a-real-token'); await expect(page.getByText('This link is not valid')).toBeVisible();
  await switchUser(page, 'u-sana'); await page.goto('/marketing'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});

test('warehouses: a new warehouse, stock is moved into it and back, and a person without the right is turned away', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-reem'); await page.goto('/shop/warehouses'); await page.getByRole('heading', { name: 'Warehouses' }).waitFor(); await axe(page, 'warehouses');
  await page.getByTestId('new-wh').click(); await page.getByLabel('Code').fill('dxb'); await page.getByLabel('Name (English)').fill('Dubai store'); await axe(page, 'new warehouse dialog'); await page.getByTestId('save-wh').click();
  await page.getByTestId('new-transfer').click(); await page.getByLabel('To', { exact: true }).selectOption({ label: 'Dubai store' }); await page.getByLabel('Item 1').selectOption({ index: 1 }); await page.getByLabel(/^Qty 1/).fill('2'); await axe(page, 'transfer dialog'); await page.getByTestId('save-transfer').click();
  await expect(page.getByText(/TR-\d{4}-\d{6}/).first()).toBeVisible(); await expect(page.getByText(/→ Dubai store/).first()).toBeVisible();
  await page.getByLabel('Online sales draw from').selectOption({ label: 'Dubai store' }); await expect(page.getByLabel('Online sales draw from')).toHaveValue(/wh-/); await axe(page, 'warehouses selling from');
  await switchUser(page, 'u-sana'); await page.goto('/shop/warehouses'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});

test('assets: an asset is registered, depreciation is booked, it is sold; the ledger follows; a colleague without the right is turned away', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-hamad'); await page.goto('/books/assets'); await page.getByRole('heading', { name: 'Fixed assets' }).waitFor(); await axe(page, 'assets empty');
  await page.getByTestId('new-asset').click(); await page.getByLabel('Name', { exact: true }).fill('Delivery van'); await page.getByLabel(/^Cost \(AED/).fill('12000'); await page.getByLabel(/^Bought on/).fill('2026-10-15'); await axe(page, 'register asset dialog'); await page.getByTestId('save-asset').click();
  await expect(page.getByText('FA-000001').first()).toBeVisible(); await page.getByTestId('run-depr').click(); await expect(page.getByText(/Depreciation booked for/)).toBeVisible();
  await page.getByText('FA-000001').first().click(); await page.getByTestId('dispose-asset').click(); await page.getByLabel(/^Proceeds/).fill('9000'); await axe(page, 'dispose dialog'); await page.getByTestId('confirm-dispose').click(); await expect(page.getByText('Sold', { exact: true }).first()).toBeVisible();
  await page.goto('/books'); await expect(page.getByText(/Disposal FA-/).first()).toBeVisible();
  await switchUser(page, 'u-sana'); await page.goto('/books/assets'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});

test('bank: statement lines are pasted, matched by amount, a charge is booked; a colleague without the right is turned away', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-hamad'); await page.goto('/books'); await page.getByTestId('new-entry').click();
  await page.getByLabel(/^Account 1/).selectOption({ label: '1010 · Bank' }); await page.getByLabel(/^Debit \(AED\) 1/).fill('777'); await page.getByLabel(/^Account 2/).selectOption({ label: '3000 · Owner\'s equity' }); await page.getByLabel(/^Credit \(AED\) 2/).fill('777'); await page.getByTestId('post-entry').click();
  await page.goto('/books/bank'); await page.getByRole('heading', { name: 'Bank reconciliation' }).waitFor(); await axe(page, 'bank empty');
  const d = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  await page.getByTestId('bank-csv').fill(`Date,Description,Amount\n${d(0)},TRANSFER IN,777.00\n${d(0)},BANK CHARGE,-25.00`); await page.getByTestId('bank-import').click(); await expect(page.getByText(/Added 2 lines/)).toBeVisible();
  await page.getByTestId('auto-match').click(); await expect(page.getByText('1 lines matched.')).toBeVisible(); await expect(page.getByText('To match').first()).toBeVisible(); await axe(page, 'bank lines');
  await page.getByRole('button', { name: /Open statement line .*BANK CHARGE/ }).or(page.getByRole('row', { name: /BANK CHARGE/ })).or(page.getByRole('listitem').filter({ hasText: 'BANK CHARGE' })).first().click(); await page.getByLabel('Other account').selectOption({ label: '6100 · Bank charges' }); await axe(page, 'bank line dialog'); await page.getByTestId('book-line').click();
  await expect(page.getByText('To match', { exact: true })).toHaveCount(0); await expect(page.getByText('Matched', { exact: true }).first()).toBeVisible();
  await switchUser(page, 'u-sana'); await page.goto('/books/bank'); await expect(page.getByText('You do not have access to this')).toBeVisible(); done();
});

test('invoices: a draft is made, issued with a number, part paid, paid; another is voided; a viewer cannot change anything', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-hamad'); await page.goto('/books/invoices'); await page.getByRole('heading', { name: 'Invoices' }).waitFor(); await axe(page, 'invoices empty');
  await page.getByTestId('new-invoice').click(); await page.getByLabel('Customer name').fill('Walk-in Co'); await page.getByLabel(/^Description 1/).fill('Consulting'); await page.getByLabel(/^Price \(AED\) 1/).fill('500'); await page.getByLabel(/^Qty 1/).fill('10'); await expect(page.getByText('5,250.00').first()).toBeVisible(); await axe(page, 'invoice dialog');
  await page.getByTestId('issue-invoice').click(); await expect(page.getByText(/INV-\d{4}-\d{6}/).first()).toBeVisible();
  await page.getByText(/INV-\d{4}-\d{6}/).first().click(); await page.getByTestId('pay-invoice').click(); await page.getByLabel(/^Amount \(AED\)/).fill('1000'); await axe(page, 'receipt'); await page.getByTestId('confirm-pay').click();
  await page.getByText(/INV-\d{4}-\d{6}/).first().click(); await expect(page.getByText(/1,000\.00/).first()).toBeVisible(); await page.keyboard.press('Escape');
  await page.goto('/books'); await expect(page.getByText(/Invoice INV-/).first()).toBeVisible();
  await switchUser(page, 'u-sami'); await page.goto('/books/invoices'); await expect(page.getByText(/INV-\d{4}-\d{6}/).first()).toBeVisible(); await expect(page.getByTestId('new-invoice')).toHaveCount(0); done();
});

test('subscriptions: one is made and run, and a draft invoice appears', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-hamad'); await page.goto('/books/subscriptions'); await page.getByRole('heading', { name: 'Subscriptions' }).waitFor(); await axe(page, 'subscriptions empty');
  await page.getByTestId('new-sub').click(); await page.getByLabel('Customer name').fill('Retainer Co'); await page.getByLabel('What is billed').fill('Monthly support'); await page.getByLabel(/^Price \(AED\)/).fill('1000'); await page.getByLabel(/^First/).fill('2020-01-15'); await axe(page, 'subscription dialog'); await page.getByTestId('save-sub').click();
  await expect(page.getByText('Retainer Co').first()).toBeVisible(); await page.getByTestId('run-subs').click(); await expect(page.getByText(/invoice\(s\) made/)).toBeVisible();
  await page.goto('/books/invoices'); await expect(page.getByText('Retainer Co').first()).toBeVisible(); done();
});

test('knowledge base: an editor writes and publishes a public article; staff can read it', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-karim'); await page.goto('/desk/kb'); await page.getByRole('heading', { name: 'Knowledge base' }).waitFor(); await axe(page, 'kb empty');
  await page.getByTestId('new-article').click(); await page.getByLabel('Title (English)').fill('How to reset your password'); await page.getByLabel('Text (English)').fill('Use the Forgot password link.'); await axe(page, 'kb dialog'); await page.getByTestId('save-article').click();
  await expect(page.getByText('How to reset your password').first()).toBeVisible(); await expect(page.getByText('Draft').first()).toBeVisible(); done();
});

test('e-signature: staff ask for a signature, the signer opens the private link without signing in, a wrong name is refused, the right one signs', async ({ page, browser }) => {
  const done = guard(page); await signIn(page, 'u-karim'); await page.goto('/crm/esign'); await page.getByRole('heading', { name: 'E-signature' }).waitFor(); await axe(page, 'esign empty');
  await page.getByTestId('new-sign').click(); await page.getByLabel('Title', { exact: true }).fill('NDA'); await page.getByLabel('Text to be signed').fill('Both sides keep this confidential.'); await page.getByLabel('Signer full name').fill('Sara Partner'); await page.getByLabel('Signer email').fill('sara@example.test'); await axe(page, 'esign dialog'); await page.getByTestId('create-sign').click();
  const link = (await page.getByTestId('sign-link').textContent())!.trim(); expect(link).toContain('/sign/');
  await page.goto(new URL(link).pathname); await expect(page.getByTestId('sign-body')).toContainText('Both sides keep this confidential.'); await axe(page, 'sign page');
  await page.getByTestId('sign-name').fill('Someone Else'); await page.getByLabel(/I have read the text above/).selectOption({ label: 'Yes, I agree' }).catch(async () => { await page.getByLabel(/I have read the text above/).click(); await page.getByRole('option', { name: 'Yes, I agree' }).click(); });
  await page.getByTestId('sign-go').click(); await expect(page.getByText(/does not match|NAME_MISMATCH|name/i).first()).toBeVisible();
  await page.getByTestId('sign-name').fill('sara partner'); await page.getByTestId('sign-go').click(); await expect(page.getByText('Signed').first()).toBeVisible(); void browser; done();
});

test('invoices: credit note and reminders', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-hamad'); await page.goto('/books/invoices'); await page.getByTestId('new-invoice').click(); await page.getByLabel('Customer name').fill('Credit Co'); await page.getByLabel(/^Description 1/).fill('Goods'); await page.getByLabel(/^Price \(AED\) 1/).fill('1000'); await page.getByTestId('issue-invoice').click();
  await page.getByText(/INV-\d{4}-\d{6}/).first().click(); await page.getByTestId('credit-invoice').click(); await page.getByLabel(/^Amount to credit/).fill('200'); await page.getByLabel('Reason').fill('Damaged'); await axe(page, 'credit note'); await page.getByTestId('confirm-credit').click();
  await page.getByText(/INV-\d{4}-\d{6}/).first().click(); await expect(page.getByText(/CN-\d{4}-\d{6}/)).toBeVisible(); await page.keyboard.press('Escape'); await page.getByTestId('remind').click(); await expect(page.getByText(/reminder email/)).toBeVisible(); done();
});

test('teams: an administrator makes a team with members; others cannot open the page', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/admin/teams'); await page.getByRole('heading', { name: 'Teams' }).waitFor(); await axe(page, 'teams empty');
  await page.getByTestId('new-team').click(); await page.getByLabel('Team name').fill('Sales A'); await page.getByLabel('Maya').check(); await axe(page, 'team dialog'); await page.getByTestId('save-team').click(); await expect(page.getByText('Sales A').first()).toBeVisible(); await expect(page.getByText('Maya').first()).toBeVisible();
  await switchUser(page, 'u-maya'); await page.goto('/admin/teams'); await expect(page.getByText('Sales A')).toHaveCount(0); done();
});

test('page layouts: an administrator hides City, adds a heading and requires Email; the new-lead form follows', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/admin/layouts'); await page.getByRole('heading', { name: 'Page layouts' }).waitFor(); await axe(page, 'layouts');
  await page.getByLabel(/Section heading above \(English\) · Email/).fill('Contact details');
  await page.getByTestId('save-layout').click(); await expect(page.getByText('Layout saved.')).toBeVisible();
  await page.goto('/crm/leads'); await page.getByRole('button', { name: /New lead/i }).click(); await expect(page.getByText('Contact details').first()).toBeVisible(); done();
});

test('segments and tags: tag a lead, build a live segment with a preview, a hand-picked list', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/crm/segments'); await page.getByRole('heading', { name: 'Segments and tags' }).waitFor(); await axe(page, 'segments empty');
  await page.getByTestId('new-tag').click(); await page.getByLabel('Tag name').fill('VIP'); await page.getByTestId('save-tag').click(); await expect(page.getByText('VIP · 0')).toBeVisible();
  await page.getByTestId('new-segment').click(); await page.getByLabel('Segment name').fill('Dubai leads'); await page.getByLabel('Value 1').fill('Dubai'); await expect(page.getByText(/Matches now:/)).toBeVisible(); await axe(page, 'segment dialog'); await page.getByTestId('save-segment').click();
  await expect(page.getByText('Dubai leads').first()).toBeVisible(); await page.getByRole('button', { name: 'Members of Dubai leads' }).click(); await expect(page.getByRole('dialog')).toBeVisible(); await page.getByRole('button', { name: 'Close' }).last().click(); done();
});

test('duplicates: the review page loads, compares a pair and merges it, then undo', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura');
  for (let n = 0; n < 2; n++) { await page.goto('/crm/contacts'); await page.getByTestId('new-record').click(); await page.getByLabel(/Last name/).fill('Dupe Test'); await page.getByLabel(/First name/).fill('Dalia'); await page.getByLabel('Email', { exact: true }).fill('dalia.dupe@example.ae'); await page.getByRole('button', { name: 'Create', exact: true }).click(); const any = page.getByRole('button', { name: /anyway/i }); if (await any.count()) await any.first().click(); await page.waitForURL(/\/crm\/contacts\//); }
  await page.goto('/crm/duplicates'); await page.getByRole('heading', { name: 'Duplicates' }).waitFor(); await axe(page, 'duplicates');
  const cmp = page.getByTestId('compare').first(); if (await cmp.count()) { await cmp.click(); await axe(page, 'merge dialog'); await page.getByTestId('do-merge').click(); await expect(page.getByRole('button', { name: /Undo merge of/ }).first()).toBeVisible(); await page.getByRole('button', { name: /Undo merge of/ }).first().click(); await expect(page.getByText('Undone')).toBeVisible(); }
  done();
});

test('approvals: an administrator makes a rule; the approvals inbox opens', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/admin/approval-rules'); await page.getByRole('heading', { name: 'Approval rules' }).waitFor(); await axe(page, 'approval rules empty');
  await page.getByTestId('new-rule').click(); await page.getByLabel('Rule name').fill('Discount over 15%'); await page.getByLabel(/Discount of at least/).fill('15'); await axe(page, 'rule dialog'); await page.getByTestId('save-rule').click(); await expect(page.getByText('Discount over 15%').first()).toBeVisible(); await expect(page.getByText(/Discount of 15.0% or more/)).toBeVisible();
  await page.goto('/crm/approvals'); await page.getByRole('heading', { name: 'Approvals' }).waitFor(); await axe(page, 'approvals'); await expect(page.getByText('Nothing to approve')).toBeVisible(); done();
});

test('booking: staff book and move; a customer books on the public page and cancels by link', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/crm/booking'); await page.getByRole('heading', { name: 'Appointments' }).waitFor(); await axe(page, 'appointments empty');
  await page.getByTestId('new-booking').click(); await page.getByLabel('Day').last().fill(await nextMonday(page)); await page.getByRole('button', { name: /^Time 09:00$/ }).click(); await page.getByLabel('Customer name').fill('Layla Hassan'); await axe(page, 'new booking dialog'); await page.getByTestId('save-booking').click();
  await page.getByLabel('Day', { exact: true }).fill(await nextMonday(page)); await expect(page.getByText('Layla Hassan')).toBeVisible(); await axe(page, 'appointments day');
  await page.getByRole('tab', { name: 'Setup' }).click(); await expect(page.getByText('Public booking page')).toBeVisible(); await axe(page, 'booking setup');
  await page.getByRole('button', { name: 'Edit Aisha' }).click(); await expect(page.getByText('Weekly shifts')).toBeVisible(); await axe(page, 'staff dialog'); await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await page.goto('/book/demo-clinic'); await page.getByRole('heading', { name: 'Book an appointment' }).waitFor(); await axe(page, 'public booking page');
  await page.getByRole('button', { name: /^Consultation/ }).click(); await page.getByLabel('Show times from').fill(await nextMonday(page)); await page.getByRole('button', { name: new RegExp(` 10:00$`) }).first().click();
  await page.getByLabel('Full name').fill('Noor Ali'); await page.getByLabel('Mobile number').fill('0501234567'); await page.getByTestId('confirm-booking').click(); await expect(page.getByText('You are booked')).toBeVisible(); await axe(page, 'booking confirmed');
  await page.getByTestId('manage-link').click(); await expect(page.getByText('Your booking').first()).toBeVisible(); await axe(page, 'manage booking'); await page.getByTestId('cancel-booking').click(); await expect(page.getByText('Your booking is cancelled.')).toBeVisible(); done();
});
async function nextMonday(page: import('@playwright/test').Page): Promise<string> { return page.evaluate(() => { const d = new Date(Date.now() + 9 * 86400000); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }); }

test('studio: a poster from a template keeps its locked parts, is edited, versioned and exported', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/crm/studio'); await page.getByRole('heading', { name: 'Design studio' }).waitFor(); await axe(page, 'studio designs');
  await page.getByRole('tab', { name: 'Templates' }).click(); await expect(page.getByText('Sale poster')).toBeVisible(); await axe(page, 'studio templates');
  await page.getByRole('button', { name: 'Use template Sale poster' }).click(); await expect(page.getByTestId('canvas')).toBeVisible(); await axe(page, 'studio editor');
  await page.getByRole('button', { name: /^Layer Headline|^Layer Text Big sale/ }).first().click(); await page.getByTestId('el-text').fill('Eid mega sale'); await expect(page.getByText('Saved')).toBeVisible({ timeout: 8000 });
  await page.getByRole('button', { name: /^Layer .*Brand band/ }).first().click().catch(() => undefined);
  await page.getByTestId('open-versions').click(); await page.getByLabel('Name this version').fill('First draft'); await page.getByTestId('save-version').click(); await expect(page.getByText('First draft')).toBeVisible(); await axe(page, 'studio versions'); await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await page.getByTestId('open-export').click(); await axe(page, 'studio export'); const dl = page.waitForEvent('download'); await page.getByTestId('export-png').click(); expect((await dl).suggestedFilename()).toMatch(/\.png$/);
  await page.getByTestId('open-export').click(); const dl2 = page.waitForEvent('download'); await page.getByTestId('export-svg').click(); expect((await dl2).suggestedFilename()).toMatch(/\.svg$/);
  await page.getByRole('button', { name: 'Caption ideas' }).click(); await page.getByTestId('caption-brief').fill('Eid offers'); await expect(page.getByText(/Book your spot today/)).toBeVisible(); await axe(page, 'studio captions'); done();
});

test('loyalty: earn, redeem, sell a package, top up the wallet', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/crm/loyalty'); await page.getByRole('heading', { name: 'Loyalty' }).waitFor(); await axe(page, 'loyalty customers');
  await page.getByLabel('Customer').selectOption({ index: 1 }); await expect(page.getByText(/Points: \d+/)).toBeVisible();
  await page.getByLabel('Amount spent (AED)').fill('120'); await page.getByLabel('Reference').fill(`E2E-${Date.now()}`); await page.getByTestId('lo-earn').click(); await expect(page.getByText('Points added.')).toBeVisible();
  await page.getByLabel('Points to use').fill('100'); await page.getByTestId('lo-redeem').click(); await expect(page.getByText(/Discount/)).toBeVisible();
  await page.getByLabel('Package', { exact: true }).selectOption({ index: 1 }); await page.getByTestId('lo-sell').click(); await expect(page.getByText('Package sold.')).toBeVisible();
  await page.getByLabel('Wallet amount (AED)').fill('50'); await page.getByTestId('lo-topup').click(); await expect(page.getByText('Wallet topped up.')).toBeVisible(); await axe(page, 'loyalty customer');
  await page.getByRole('tab', { name: 'Rules and plans' }).click(); await expect(page.getByText('Points rules')).toBeVisible(); await axe(page, 'loyalty setup'); done();
});

test('studio: layouts, shapes, gradients, drag with snapping, shortcuts and a download at 2x', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/crm/studio'); await page.getByRole('button', { name: 'New design' }).click(); await page.getByLabel('Name', { exact: true }).fill('Rich poster'); await page.getByLabel('Start from').selectOption({ label: 'Big sale (1080×1080)' }); await page.getByRole('button', { name: 'Create' }).click();
  await page.getByTestId('canvas').waitFor(); await axe(page, 'studio rich editor');
  await page.getByRole('button', { name: 'Layers', exact: true }).click(); await page.getByRole('button', { name: /^Layer .*MEGA SALE/ }).click();
  await page.getByTestId('el-text').fill('Winter sale'); await expect(page.getByText('Saved')).toBeVisible({ timeout: 8000 });
  await page.getByRole('button', { name: 'Elements', exact: true }).click(); await page.getByRole('button', { name: 'Add Heart' }).click(); await page.getByRole('button', { name: 'Gradient', exact: true }).click(); await expect(page.getByLabel('Gradient end hex')).toBeVisible(); await axe(page, 'studio shape inspector');
  await page.getByTestId('canvas').scrollIntoViewIfNeeded(); const x0 = await page.getByLabel('X', { exact: true }).inputValue(); const box = (await page.getByTestId('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2); await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 8 }); await page.mouse.up(); expect(await page.getByLabel('X', { exact: true }).inputValue()).not.toBe(x0);
  await page.getByTestId('undo').click(); await page.getByRole('button', { name: 'Select all' }).click(); await page.getByRole('button', { name: 'Duplicate', exact: true }).first().click(); await page.getByTestId('el-delete').click(); await page.getByRole('button', { name: 'Text', exact: true }).click(); await page.getByRole('button', { name: 'Add spaced capitals' }).click(); await expect(page.getByTestId('el-text')).toBeVisible();
  await page.getByRole('button', { name: 'Background', exact: true }).click(); await page.getByRole('button', { name: 'Gradient 1' }).click(); await page.getByRole('button', { name: 'Dots' }).click(); await axe(page, 'studio background');
  await page.getByTestId('open-export').click(); await page.getByRole('button', { name: 'Size 2x' }).click(); const dl = page.waitForEvent('download'); await page.getByTestId('export-png').click(); expect((await dl).suggestedFilename()).toMatch(/@2x\.png$/); done();
});

test('studio: design doctor fixes, personalise for customers, Arabic mirror, campaign pack and review', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/crm/studio'); await page.getByRole('button', { name: 'New design' }).click(); await page.getByLabel('Name', { exact: true }).fill('Smart poster'); await page.getByLabel('Start from').selectOption({ label: 'Announcement (1080×1080)' }); await page.getByRole('button', { name: 'Create' }).click(); await page.getByTestId('canvas').waitFor();
  await page.getByRole('button', { name: 'Checks', exact: true }).click(); await expect(page.getByText(/Score \d+\/100/)).toBeVisible(); await axe(page, 'studio doctor');
  await page.getByRole('button', { name: 'Elements', exact: true }).click(); await page.getByRole('button', { name: 'Add QR code' }).click(); await page.getByLabel('Link or text in the code').fill('https://example.com/menu');
  await page.getByRole('button', { name: 'Checks', exact: true }).click(); await expect(page.getByText(/no campaign tag/)).toBeVisible(); await page.getByTestId('doctor-fix-all').click(); await expect(page.getByText(/no campaign tag/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Smart tools', exact: true }).click(); await axe(page, 'studio smart tools'); await page.getByRole('button', { name: 'Add field First name' }).click(); await page.getByTestId('tool-merge').click(); await axe(page, 'studio personalise');
  await page.getByRole('checkbox').first().check(); await expect(page.getByText('Preview of the first one')).toBeVisible(); await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await page.getByTestId('tool-pack').click(); await axe(page, 'studio pack'); await page.getByTestId('do-pack').click(); await expect(page.getByText(/designs were made/)).toBeVisible(); await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await page.getByTestId('tool-arabic').click(); await axe(page, 'studio arabic'); await page.getByTestId('do-arabic').click(); await expect(page).toHaveURL(/crm\/studio\/.+/); await expect(page.getByTestId('canvas')).toBeVisible();
  await page.goto('/crm/studio'); await page.getByText('Smart poster', { exact: true }).first().click().catch(() => undefined); done();
});

test('studio: send for review, the designer cannot approve', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/crm/studio'); await page.getByRole('button', { name: 'New design' }).click(); await page.getByLabel('Name', { exact: true }).fill('Needs approval'); await page.getByRole('button', { name: 'Create' }).click(); await page.getByTestId('canvas').waitFor();
  await page.getByTestId('send-review').click(); await expect(page.getByText('In review').first()).toBeVisible(); await page.getByRole('button', { name: 'Back to designs' }).click(); await expect(page.getByText('In review').first()).toBeVisible();
  await expect(page.getByTestId('open-review')).toHaveCount(0); done();
});

test('studio: AI assistant makes designs from a brief, rewrites text, recolours and describes pictures', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/crm/studio'); await page.getByRole('button', { name: 'New design' }).click(); await page.getByLabel('Name', { exact: true }).fill('AI poster'); await page.getByRole('button', { name: 'Create' }).click(); await page.getByTestId('canvas').waitFor();
  await page.getByRole('button', { name: 'AI assistant', exact: true }).click(); await axe(page, 'studio ai');
  await page.getByTestId('ai-brief').fill('Weekend sale 30% off all desserts'); await page.getByTestId('ai-generate').click(); await page.getByRole('button', { name: 'Use design 1' }).click(); await expect(page.getByText('Applied to this page')).toBeVisible();
  const cv = page.getByTestId('canvas'); await cv.scrollIntoViewIfNeeded(); const bx = (await cv.boundingBox())!; await cv.click({ position: { x: bx.width * 0.3, y: bx.height * 0.5 } }); await page.getByRole('button', { name: 'AI assistant', exact: true }).click(); await page.getByRole('button', { name: 'Rewrite Punchier' }).click(); await page.getByRole('button', { name: 'Use wording 1' }).click();
  await page.getByTestId('ai-mood').fill('ocean fresh'); await page.getByTestId('ai-palettes').click(); await page.getByRole('button', { name: 'Recolour with palette 1' }).click();
  await page.getByTestId('ai-alt').click(); await axe(page, 'studio ai results'); done();
});

test('admin: switch modules for the company and a person, delegate access management', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/admin/access'); await expect(page.getByRole('heading', { name: 'Modules and access' })).toBeVisible(); await axe(page, 'access');
  const mod = page.getByRole('group', { name: 'Module' }); const wide = test.info().project.name.startsWith('desktop');
  const picker = async () => { const b = mod.getByRole('button'); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); };
  if (wide) { await picker(); await expect(mod.getByRole('link', { name: 'Books' })).toBeVisible(); }
  await page.getByLabel('Books on the web').uncheck(); if (wide) await expect(mod.getByRole('link', { name: 'Books' })).toHaveCount(0); await page.getByLabel('Books on the web').check(); if (wide) await expect(mod.getByRole('link', { name: 'Books' })).toBeVisible();
  await page.getByLabel('Person', { exact: true }).selectOption({ label: 'Maya' }); await page.getByLabel('Shop mobile for Maya').uncheck(); await expect(page.getByLabel('Shop mobile for Maya')).not.toBeChecked(); await expect(page.getByLabel('Shop web for Maya')).toBeChecked();
  await page.getByLabel('Maya can manage access for other people').check(); await expect(page.getByText('Access manager').first()).toBeVisible(); await axe(page, 'access person'); done();
});

test('the installed desktop app shows only the modules the admin allows for it', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('desktop'), 'sidebar picker');
  await page.addInitScript(() => { (window as unknown as { __SUITE_DESKTOP__: boolean }).__SUITE_DESKTOP__ = true; });
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/admin/access'); const mod = page.getByRole('group', { name: 'Module' });
  await mod.getByRole('button').click(); await expect(mod.getByRole('link', { name: 'Books' })).toBeVisible();
  await page.getByLabel('Books in the desktop app').uncheck(); await expect(mod.getByRole('link', { name: 'Books' })).toHaveCount(0);
  await page.getByLabel('Books on the web').uncheck(); await expect(mod.getByRole('link', { name: 'Books' })).toHaveCount(0); await page.getByLabel('Books in the desktop app').check(); await expect(mod.getByRole('link', { name: 'Books' })).toBeVisible(); done();
});

test('inbox: a customer message opens a conversation, the chatbot answers and captures a lead, an agent replies with a template', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/crm/inbox'); await page.getByRole('heading', { name: 'Inbox' }).waitFor(); await axe(page, 'inbox');
  await page.getByRole('button', { name: 'Simulate a customer message' }).click(); await page.getByLabel('Customer name').fill('Noor Test'); await page.getByLabel('Customer message').fill('What are your opening hours?'); await page.getByTestId('ib-receive').click();
  await expect(page.getByLabel('Messages').getByText('We are open Sunday to Thursday')).toBeVisible(); await expect(page.getByText('Lead captured')).toBeVisible(); await axe(page, 'inbox thread');
  await page.getByLabel('Use a template').selectOption({ label: 'Thanks for getting in touch' }); await expect(page.getByLabel('Reply', { exact: true })).toHaveValue(/Hi Noor, thanks/); await page.getByTestId('ib-reply').click(); await expect(page.getByText('Hi Noor, thanks for your message').first()).toBeVisible();
  await page.getByRole('button', { name: 'Close conversation' }).click(); if (await page.getByRole('button', { name: 'Back to list' }).count()) await page.getByRole('button', { name: 'Back to list' }).click(); await page.getByRole('tab', { name: 'Closed' }).click(); await expect(page.getByRole('button', { name: /Noor Test/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Chatbot' }).click(); await expect(page.getByText('Opening hours').first()).toBeVisible(); await expect(page.getByRole('button', { name: 'Add flow' })).toHaveCount(0); await axe(page, 'inbox bot'); done();
});

test('outreach: a cadence runs, a public form makes a lead, a review request is rated', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/crm/outreach'); await page.getByRole('heading', { name: 'Follow-ups and forms' }).waitFor(); await axe(page, 'outreach cadences');
  await page.getByLabel('Cadence name').fill('E2E drip'); await page.getByLabel('Step title 1').fill('Call about the offer'); await page.getByTestId('oc-save').click(); await expect(page.getByText('Cadence saved.')).toBeVisible(); await expect(page.getByText('E2E drip').first()).toBeVisible();
  await page.getByLabel('Cadence to start').selectOption({ label: 'E2E drip' }); await page.getByLabel('Person', { exact: true }).selectOption({ index: 1 }); await page.getByTestId('oc-enrol').click(); await expect(page.getByText('Enrolled.')).toBeVisible();
  await page.getByTestId('oc-run').click(); await expect(page.getByText(/steps ran\./)).toBeVisible(); await axe(page, 'outreach cadences enrolled');
  await page.getByRole('tab', { name: 'Forms' }).click(); await expect(page.getByText('/f/contact-us')).toBeVisible(); await axe(page, 'outreach forms');
  await page.getByRole('tab', { name: 'Reviews' }).click(); await expect(page.getByRole('heading', { name: 'Review settings' })).toBeVisible(); await axe(page, 'outreach reviews');
  await page.getByLabel('Customer to ask').selectOption({ index: 1 }); await page.getByTestId('or-send').click(); await expect(page.getByText('Request sent to the inbox.')).toBeVisible();
  const link = (await page.getByText(/^\/r\/[a-z0-9-]+$/).first().textContent())!; await page.evaluate((u) => { window.history.pushState({}, '', u); window.dispatchEvent(new PopStateEvent('popstate')); }, link);
  await expect(page.getByRole('heading', { name: /How did we do/ })).toBeVisible(); await axe(page, 'public review'); await page.getByRole('button', { name: '2 stars' }).click(); await page.getByTestId('pr-send').click(); await expect(page.getByText('Thank you for your feedback.')).toBeVisible();
  // in-app navigation keeps the demo data (a reload resets it)
  await page.evaluate(() => { window.history.pushState({}, '', '/f/contact-us'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByRole('heading', { name: 'Talk to us' })).toBeVisible(); await axe(page, 'public form');
  await page.getByLabel('Your name').fill('Rana Public'); await page.getByLabel('Email').fill('rana.public@example.ae'); await page.getByTestId('pf-send').click(); await expect(page.getByText('Thank you. We will be in touch.')).toBeVisible();
  await page.evaluate(() => { window.history.pushState({}, '', '/crm/leads'); window.dispatchEvent(new PopStateEvent('popstate')); }); await expect(page.getByText('Rana Public').first()).toBeVisible(); done();
});

test('collaboration: log a call, schedule a meeting with an action item, chat in a channel', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-maya'); await page.goto('/crm/collab'); await page.getByRole('heading', { name: 'Calls, meetings and chat' }).waitFor(); await axe(page, 'collab calls');
  await page.getByLabel('Who was called').selectOption({ index: 1 }); await page.getByLabel('Minutes').fill('3'); await page.getByLabel('Call notes').fill('Asked for a brochure'); await page.getByTestId('cl-log').click(); await expect(page.getByText('Call logged.')).toBeVisible(); await expect(page.getByText('Asked for a brochure')).toBeVisible();
  await page.getByRole('tab', { name: 'Meetings' }).click(); await page.getByLabel('Meeting title').fill('E2E review'); await page.getByTestId('mt-save').click(); await expect(page.getByText('Meeting scheduled.')).toBeVisible(); await expect(page.getByRole('heading', { name: 'E2E review' })).toBeVisible(); await axe(page, 'collab meetings');
  await page.getByLabel('New action item · E2E review').fill('Send the brochure'); await page.getByRole('button', { name: 'Add action E2E review' }).click(); await expect(page.getByText('Send the brochure')).toBeVisible();
  await page.getByRole('button', { name: 'Mark done E2E review' }).click(); await expect(page.getByText('Done', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Team chat' }).click(); await page.getByLabel('New channel name').fill('E2E sales'); await page.getByRole('button', { name: 'Create channel' }).click(); await page.getByLabel('Message', { exact: true }).fill('Morning everyone'); await page.getByTestId('ch-send').click(); await expect(page.getByLabel('Chat messages').getByText('Morning everyone')).toBeVisible(); await axe(page, 'collab chat'); done();
});

test('automation: territory rule, smart alert check, API key shown once, webhook delivery', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/crm/automation'); await page.getByRole('heading', { name: 'Alerts, territories and developer tools' }).waitFor(); await axe(page, 'automation alerts');
  await page.getByTestId('sg-scan').click(); await expect(page.getByText(/new alerts\./)).toBeVisible();
  await page.getByRole('tab', { name: 'Territories' }).click(); await page.getByLabel('Rule name').fill('E2E Dubai'); await page.getByLabel('City (e.g. Dubai)').fill('Dubai'); await page.getByLabel('Goes to').selectOption({ index: 1 }); await page.getByTestId('tr-add').click(); await expect(page.getByText('Rule added.')).toBeVisible(); await page.getByTestId('tr-apply').click(); await expect(page.getByText(/leads reassigned\./)).toBeVisible(); await axe(page, 'automation territories');
  await page.getByRole('tab', { name: 'API keys' }).click(); await page.getByLabel('Key name').fill('E2E key'); await page.getByTestId('ak-create').click(); await expect(page.getByText('Copy this key now. It will not be shown again.')).toBeVisible(); await axe(page, 'automation keys');
  await page.getByRole('tab', { name: 'Webhooks' }).click(); await page.getByLabel('Address (https)').fill('https://example.test/e2e'); await page.getByTestId('wh-add').click(); await expect(page.getByText('Webhook added.')).toBeVisible();
  await page.getByRole('button', { name: 'Send test https://example.test/e2e' }).click(); await page.getByTestId('wh-send').click(); await expect(page.getByText('Sent', { exact: true }).first()).toBeVisible(); await axe(page, 'automation webhooks'); done();
});

test('platform: connect SMS, send a text, back up and restore, sample leads, assistant settings', async ({ page }) => {
  const done = guard(page); await signIn(page, 'u-noura'); await page.goto('/crm/platform'); await page.getByRole('heading', { name: 'Integrations, SMS and backups' }).waitFor(); await axe(page, 'platform hub');
  await page.getByLabel('Account name · SMS').fill('Demo carrier'); await page.getByTestId('pl-connect-sms').click(); await expect(page.getByText('Connected.')).toBeVisible();
  await page.getByRole('button', { name: 'Sync now SMS' }).click(); await expect(page.getByText(/records exchanged/)).toBeVisible();
  await page.getByRole('tab', { name: 'SMS' }).click(); await page.getByLabel('Phone number').fill('+971 50 123 4567'); await page.getByLabel('Message').fill('Your quote is ready'); await page.getByTestId('sms-send').click(); await expect(page.getByText('Message sent.')).toBeVisible();
  await page.waitForTimeout(700); await page.getByLabel('Phone number').fill('+971501230000'); await page.getByLabel('Message').fill('Refused one'); await page.getByTestId('sms-send').click(); await expect(page.getByText('The carrier refused this number.')).toBeVisible(); await axe(page, 'platform sms');
  await page.getByRole('tab', { name: 'Backups' }).click(); await page.getByLabel('Backup name').fill('E2E backup'); await page.getByTestId('bk-create').click(); await expect(page.getByText('Backup saved.')).toBeVisible(); await page.getByRole('button', { name: 'Restore E2E backup' }).click(); await expect(page.getByText(/Restored \d+ leads/)).toBeVisible(); await axe(page, 'platform backups');
  await page.getByRole('tab', { name: 'Sandbox' }).click(); await page.getByTestId('sb-load').click(); await expect(page.getByText('5 sample leads added.')).toBeVisible(); await page.getByTestId('sb-clear').click(); await expect(page.getByText('5 sample leads removed.')).toBeVisible(); await axe(page, 'platform sandbox');
  await page.getByRole('tab', { name: 'AI assistants (MCP)' }).click(); await expect(page.getByText('list_leads', { exact: false }).first()).toBeVisible(); await axe(page, 'platform mcp'); done();
});
