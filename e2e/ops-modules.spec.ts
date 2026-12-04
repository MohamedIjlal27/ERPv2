import { axe, expect, login, test } from './fixtures';

test('TIP-1 manager switches to a shared pool; every dirham is still paid out', async ({ page }) => {
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/tips');
  await expect(page.getByRole('heading', { name: 'How tips are shared' })).toBeVisible();
  await axe(page, 'S59 tips with rules');
  const totalBefore = await page.getByText(/Total/).last().innerText();
  await page.getByRole('tab', { name: 'One pool, shared equally' }).click();
  await page.getByRole('button', { name: 'Save tip rule' }).click();
  await expect(page.getByText('Tip rule saved')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'From own tables' })).toBeVisible();
  expect(await page.getByText(/Total/).last().innerText()).toBe(totalBefore);
  // guests now see that tips go to the team, not one person
  await page.goto('/t/demo-12/pay');
  await page.getByRole('button', { name: /You pay/ }).click();
  await expect(page.getByText('Shared by the team')).toBeVisible();
});

test('TIP-2 a waiter cannot see or change the rule', async ({ page }) => {
  await login(page, 'Maya · Waiter');
  await page.goto('/dashboard/tips');
  await expect(page.getByRole('heading', { name: 'How tips are shared' })).toHaveCount(0);
});

test('DEV-1 manager pairs, disables and removes a device', async ({ page }) => {
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/devices');
  await axe(page, 'S69 devices');
  await page.getByRole('textbox', { name: /^Name/ }).fill('Terrace phone');
  await page.getByRole('button', { name: 'Create pairing code' }).click();
  await expect(page.getByText(/Pairing code for Terrace phone/)).toBeVisible();
  await expect(page.getByText(/\d{6} · valid for 15 minutes/)).toBeVisible();
  await expect(page.getByText('Waiting to pair')).toBeVisible();
  await page.getByRole('button', { name: 'Disable Front phone (demo terminal)' }).click();
  await expect(page.getByText('Disabled', { exact: true })).toBeVisible();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Remove Terrace phone' }).click();
  await page.getByRole('button', { name: 'Remove for good' }).click();
  await expect(page.getByText('Terrace phone', { exact: true })).toHaveCount(0);
});

test('DEV-2 a waiter has no Devices page', async ({ page }) => {
  await login(page, 'Maya · Waiter');
  await page.goto('/dashboard/devices');
  await expect(page.getByText(/not allowed|don.t have access|no access|permission/i).first()).toBeVisible();
});

test('RCPT-1 cashier sends a receipt by SMS; a bad number is refused', async ({ page }) => {
  await login(page, 'Aisha · Cashier');
  await page.goto('/dashboard/payments');
  await page.getByRole('row', { name: /Paid/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Receipt' })).toBeVisible();
  await axe(page, 'S57 payment with receipt card');
  await page.getByRole('tab', { name: 'SMS' }).click();
  await page.getByRole('textbox', { name: 'Guest mobile' }).fill('12345');
  await expect(page.getByRole('button', { name: 'Send receipt' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Guest mobile' }).fill('050 123 4567');
  await page.getByRole('button', { name: 'Send receipt' }).click();
  await expect(page.getByText(/Receipt queued for \+971/)).toBeVisible();
  await expect(page.getByText(/queued \(no email\/SMS provider connected yet\)/)).toBeVisible();
});

test('PICK-1 a pickup counter gives guests an order number and tells them when it is ready', async ({ page }) => {
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/tables');
  await page.getByRole('textbox', { name: /New table name/ }).fill('Pool bar');
  await page.getByRole('tab', { name: 'Pickup counter' }).click();
  await page.getByRole('button', { name: 'Add counter' }).click();
  const card = page.getByRole('heading', { name: /Pool bar/ }).first();
  await expect(card).toBeVisible();
  const path = await page.getByText(/^\/t\/demo-/).last().innerText();

  await page.goto(path + '/menu');
  await page.getByRole('button', { name: /Fresh lemon/ }).click();
  await page.getByTestId('add-to-order').click();
  await page.getByTestId('view-order').click();
  await page.getByTestId('order-pay-later').click();
  await expect(page.getByText('#1', { exact: true })).toBeVisible();
  await expect(page.getByText('Pickup counter Pool bar')).toBeVisible();

  await page.goto('/dashboard/orders');
  await page.getByRole('button', { name: 'Accept' }).first().click();
  await page.getByRole('button', { name: 'Ready for pickup' }).first().click();
  await page.goto(path + '/order?id=' + (await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('fakedb:v12:venue-demo')) ?? '') ?? '{}').orders ?? {}).pop())));
  await expect(page.getByText('Ready for pickup').first()).toBeVisible();
});

test('DIET-1 guests can filter the menu by diet and allergen', async ({ page }) => {
  await page.goto('/t/demo-12/menu');
  await expect(page.getByText('Grilled hammour')).toBeVisible();
  await axe(page, 'S16 menu with filters');
  await page.getByRole('button', { name: 'Vegan', exact: true }).click();
  await expect(page.getByText('Hummus')).toBeVisible();
  await expect(page.getByText('Grilled hammour')).toHaveCount(0);
  await expect(page.getByText(/Always tell staff about allergies/)).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Without Milk' }).click();
  await expect(page.getByText('Grilled halloumi')).toHaveCount(0);
  await expect(page.getByText('Hummus')).toBeVisible();
});

test('LINK-1 payment links can be shared by WhatsApp, SMS or email', async ({ page }) => {
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/links');
  await expect(page.getByRole('button', { name: /^SMS / }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Email / }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^WhatsApp / }).first()).toBeVisible();
});
