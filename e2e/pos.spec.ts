import type { Page } from '@playwright/test';
import { axe, expect, test } from './fixtures';

async function unlock(page: Page, pin: string) {
  await page.goto('/pos');
  for (const d of pin) await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByRole('button', { name: 'Enter PIN' }).click();
  await expect(page).toHaveURL(/\/pos\/register/);
}
const addItem = async (page: Page, name: RegExp) => {
  const menuTab = page.getByRole('tab', { name: 'Menu', exact: true });
  if (await menuTab.isVisible()) await menuTab.click(); // phone: menu and ticket are tabs
  await page.getByRole('button', { name }).first().click();
};
/** phone layout shows the ticket behind a tab */
const showTicket = async (page: Page) => {
  await page.getByRole('button', { name: 'Back to floor' }).or(page.getByRole('tab', { name: /^Ticket \(/ })).first().waitFor();
  const t = page.getByRole('tab', { name: /^Ticket \(/ });
  if ((await t.isVisible()) && (await t.getAttribute('aria-selected')) !== 'true') await t.click();
};

test.describe('Halabill POS', () => {
  test('POS-1 lock screen: wrong PIN refused, right PIN opens the register', async ({ page }) => {
    await page.goto('/pos');
    await axe(page, 'POS lock');
    for (const d of '0000') await page.getByRole('button', { name: d, exact: true }).click();
    await page.getByRole('button', { name: 'Enter PIN' }).click();
    await expect(page.getByText('PIN not recognised for this venue.')).toBeVisible();
    await unlock(page, '2222');
    await expect(page.getByRole('heading', { name: 'Floor', level: 1 })).toBeVisible();
    await axe(page, 'POS floor');
  });

  test('POS-2 dine-in: seat, add items, send to kitchen and bar, guest sees the same bill', async ({ page, context }) => {
    await unlock(page, '4444'); // waiter
    await page.getByRole('button', { name: /^Table 5 Free/ }).click();
    await page.getByRole('button', { name: 'Open ticket' }).click();
    await addItem(page, /^Hummus, /);
    await addItem(page, /^Karak tea, /);
    await showTicket(page);
    await expect(page.getByRole('heading', { name: 'Table 5' })).toBeVisible();
    await expect(page.getByRole('listitem', { name: /1 × Hummus.*New/ })).toBeVisible();
    await axe(page, 'POS ticket');
    await page.getByRole('button', { name: 'Send 2 to kitchen' }).click();
    await expect(page.getByText('Sent: 2 kitchen ticket(s).')).toBeVisible();
    await expect(page.getByRole('listitem', { name: /1 × Hummus.*Sent/ })).toBeVisible();

    const guest = await context.newPage();
    await guest.goto('/t/demo-5/bill');
    await expect(guest.getByText('1 × Hummus')).toBeVisible();
    await expect(guest.getByText('1 × Karak tea')).toBeVisible();

    await page.getByRole('tab', { name: 'Kitchen' }).click();
    await expect(page.getByRole('article', { name: /Table 5/ })).toContainText('Hummus');
    await axe(page, 'KDS');
    await page.getByRole('tab', { name: 'Bar' }).click();
    await expect(page.getByRole('article', { name: /Table 5/ })).toContainText('Karak tea');
    await page.getByRole('button', { name: 'Bump Table 5' }).click();
    await expect(page.getByText('No tickets. All caught up.')).toBeVisible();
  });

  test('POS-3 voiding a sent item needs a manager PIN', async ({ page }) => {
    await unlock(page, '4444');
    await page.getByRole('button', { name: /^Table 6 Free/ }).click();
    await page.getByRole('button', { name: 'Open ticket' }).click();
    await addItem(page, /^Hummus, /);
    await showTicket(page);
    await page.getByRole('button', { name: 'Send 1 to kitchen' }).click();
    await page.getByRole('listitem', { name: /1 × Hummus/ }).click();
    await page.getByRole('textbox', { name: 'Reason to void' }).fill('guest changed mind');
    await page.getByRole('button', { name: 'Void line' }).click();
    await expect(page.getByRole('dialog', { name: 'Manager approval' })).toBeVisible();
    await axe(page, 'POS manager approval');
    for (const d of '3333') await page.getByRole('button', { name: d, exact: true }).click(); // cashier: not enough
    await page.getByRole('button', { name: 'Enter PIN' }).click();
    await expect(page.getByText('That PIN can’t approve this.')).toBeVisible();
    for (const d of '2222') await page.getByRole('button', { name: d, exact: true }).click();
    await page.getByRole('button', { name: 'Enter PIN' }).click();
    await expect(page.getByRole('listitem', { name: /1 × Hummus.*Void/ })).toBeVisible();
  });

  test('POS-4 takeaway paid in cash with change; needs an open shift; shift closes with variance', async ({ page }) => {
    await unlock(page, '3333'); // cashier
    await page.getByRole('button', { name: 'New takeaway' }).click();
    await page.getByRole('textbox', { name: 'Name on the order (optional)' }).fill('Ali');
    await page.getByRole('button', { name: 'Start order' }).click();
    await addItem(page, /^Karak tea, /);
    await showTicket(page);
    await page.getByRole('button', { name: /^Pay · / }).click();
    await page.getByRole('button', { name: /^AED\s*20\.00$|^⁨AED 20\.00⁩$/ }).first().click().catch(async () => page.getByRole('button', { name: /20\.00/ }).first().click());
    await page.getByRole('button', { name: 'Take cash' }).click();
    await expect(page.getByText('Open a shift (Shift & cash) before taking cash.')).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    await page.getByRole('tab', { name: 'Shift & cash' }).click();
    await page.getByRole('textbox', { name: 'Opening float (AED)' }).fill('500');
    await page.getByRole('button', { name: 'Open shift' }).click();
    await expect(page.getByText('Shift open.')).toBeVisible();
    await axe(page, 'POS shift');

    await page.getByRole('tab', { name: 'Register' }).click();
    await page.getByRole('button', { name: /^Takeaway · Ali/ }).click();
    await showTicket(page);
    await page.getByRole('button', { name: /^Pay · / }).click();
    await page.getByRole('button', { name: /20\.00/ }).first().click();
    await expect(page.getByText('Change')).toBeVisible();
    await axe(page, 'POS pay cash');
    await page.getByRole('button', { name: 'Take cash' }).click();
    await expect(page.getByText(/Paid .* cash\. Change .*\. Receipt HLK-\d{6}\./)).toBeVisible();

    await page.getByRole('tab', { name: 'Shift & cash' }).click();
    await page.getByRole('textbox', { name: 'AED 500', exact: true }).fill('1');
    await page.getByRole('button', { name: 'Close shift' }).click();
    await expect(page.getByRole('heading', { name: 'Shift report (Z)' })).toBeVisible();
    await expect(page.getByText('Short')).toBeVisible(); // 500 float + sale counted as 500 only
  });

  test('POS-5 card split in two, the second payer clears the bill', async ({ page }) => {
    await unlock(page, '2222');
    await page.getByRole('button', { name: /^Table 9 Free/ }).click();
    await page.getByRole('button', { name: 'Open ticket' }).click();
    await addItem(page, /^Grilled hammour, /);
    await showTicket(page);
    await page.getByRole('button', { name: /^Pay · / }).click();
    await page.getByRole('button', { name: 'Split evenly between: +1' }).click();
    await page.getByRole('tab', { name: 'Card (terminal)' }).click();
    await page.getByRole('button', { name: /^Charge / }).click();
    await expect(page.getByText(/Card approved/)).toBeVisible();
    await page.getByRole('button', { name: /^Pay · / }).click();
    await page.getByRole('tab', { name: 'Card (terminal)' }).click();
    await page.getByRole('button', { name: /^Charge / }).click();
    await expect(page.getByText('Paid', { exact: true })).toBeVisible();
  });

  test('POS-6 Arabic register is right-to-left with no sideways scroll', async ({ page }) => {
    await unlock(page, '2222');
    await page.getByRole('radio', { name: 'عربي' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
