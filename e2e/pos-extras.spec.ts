import type { Page } from '@playwright/test';
import { axe, expect, login, test } from './fixtures';

async function unlock(page: Page, pin: string, venue?: RegExp) {
  await page.goto('/pos');
  if (venue) await page.getByRole('radio', { name: venue }).click();
  for (const d of pin) await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByRole('button', { name: 'Enter PIN' }).click();
  await expect(page).toHaveURL(/\/pos\/register/);
}
const addItem = async (page: Page, name: RegExp) => {
  const menuTab = page.getByRole('tab', { name: 'Menu', exact: true });
  if (await menuTab.isVisible()) await menuTab.click();
  await page.getByRole('button', { name }).first().click();
};
const showTicket = async (page: Page) => {
  await page.getByRole('button', { name: 'Back to floor' }).or(page.getByRole('tab', { name: /^Ticket \(/ })).first().waitFor();
  const t = page.getByRole('tab', { name: /^Ticket \(/ });
  if ((await t.isVisible()) && (await t.getAttribute('aria-selected')) !== 'true') await t.click();
};
const openShift = async (page: Page) => {
  await page.getByRole('tab', { name: 'Shift & cash' }).click();
  await page.getByRole('textbox', { name: /^Opening float/ }).fill('500');
  await page.getByRole('button', { name: 'Open shift' }).click();
  await expect(page.getByText('Shift open.')).toBeVisible();
  await page.getByRole('tab', { name: 'Register' }).click();
};

test('PRN-1 sending prints a kitchen ticket; cash prints a receipt and opens the drawer', async ({ page }) => {
  await unlock(page, '2222');
  await openShift(page);
  await page.getByRole('button', { name: 'New takeaway' }).click();
  await page.getByRole('textbox', { name: 'Name on the order (optional)' }).fill('Rana');
  await page.getByRole('button', { name: 'Start order' }).click();
  await addItem(page, /^Hummus, /);
  await showTicket(page);
  await page.getByRole('button', { name: 'Send 1 to kitchen' }).click();
  await expect(page.getByText('Sent: 1 kitchen ticket(s).')).toBeVisible();
  await page.getByRole('button', { name: /^Pay · / }).click();
  await page.getByRole('button', { name: /^Exact / }).click();
  await page.getByRole('button', { name: 'Take cash' }).click();
  await expect(page.getByText(/Receipt HLK-\d{6}/)).toBeVisible();
  await page.getByRole('tab', { name: 'Printers' }).click();
  const log = page.getByRole('log', { name: 'Print log' });
  await expect(log).toContainText('KITCHEN - COURSE 1');
  await expect(log).toContainText('1 Hummus');
  await expect(log).toContainText('TAX INVOICE');
  await expect(log).toContainText('drawer opened');
  await axe(page, 'POS printers');
});

test('STK-1 receiving stock brings a sold-out dish back for guests', async ({ page, context }) => {
  const guest = await context.newPage();
  await guest.goto('/t/demo-12/menu');
  await expect(guest.getByRole('button', { name: /Kibbeh/ })).toContainText('Sold out');
  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/stock');
  await expect(page.getByRole('heading', { name: 'Stock', level: 1 })).toBeVisible();
  await axe(page, 'dashboard stock');
  await page.getByRole('row', { name: /Kibbeh \(frozen\)/ }).click();
  await page.getByRole('textbox', { name: /^Amount/ }).fill('12');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Kibbeh (frozen) updated.')).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole('button', { name: /Kibbeh/ })).not.toContainText('Sold out');
});

test('CUR-1 owner switches the Marina branch to KWD after settling its bill; guests see KWD with 3 decimals', async ({ page, context }) => {
  // settle Marina's open bill on the Marina register (manager Layla)
  await unlock(page, '8888', /Marina/);
  await page.getByRole('button', { name: /^Table M2/ }).click();
  await showTicket(page);
  await page.getByRole('button', { name: /^Pay · / }).click();
  await page.getByRole('tab', { name: 'Card (terminal)' }).click();
  await page.getByRole('button', { name: /^Charge / }).click();
  await expect(page.getByText(/Card approved/)).toBeVisible();

  const owner = await context.newPage();
  await login(owner, 'Noura · Owner');
  await owner.goto('/dashboard/settings');
  await owner.getByRole('radiogroup', { name: 'Venue' }).getByRole('radio', { name: /Marina/ }).click();
  await owner.getByRole('radio', { name: /^KWD/ }).click();
  await owner.getByRole('button', { name: 'Switch to KWD' }).click();
  await owner.getByRole('button', { name: 'Yes, switch to KWD' }).click();
  await expect(owner.getByText(/Now trading in KWD/)).toBeVisible();
  await axe(owner, 'settings currency');

  const guest = await context.newPage();
  await guest.goto('/t/marina-1/menu');
  await expect(guest.getByRole('button', { name: /^Shakshuka/ })).toContainText(/KWD\s*42\.000/);
});

test('OFF-1 offline: ring in, send, take cash; it syncs when back online', async ({ page }) => {
  await unlock(page, '2222');
  await openShift(page);
  await page.getByRole('button', { name: /^Connection: Online/ }).click();
  await page.getByRole('button', { name: 'Work offline (try it)' }).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Connection: Offline/ })).toBeVisible();

  await page.getByRole('button', { name: 'New takeaway' }).click();
  await page.getByRole('textbox', { name: 'Name on the order (optional)' }).fill('Sam');
  await page.getByRole('button', { name: 'Start order' }).click();
  await addItem(page, /^Karak tea, /);
  await showTicket(page);
  await expect(page.getByRole('listitem', { name: /1 × Karak tea/ })).toContainText('Waiting to sync');
  await page.getByRole('button', { name: 'Send 1 to kitchen' }).click();
  await expect(page.getByText(/Printed in the kitchen/)).toBeVisible();
  await page.getByRole('button', { name: /^Pay · / }).click();
  await page.getByRole('button', { name: /^Exact / }).click();
  await page.getByRole('button', { name: 'Take cash' }).click();
  await expect(page.getByText(/cash offline/)).toBeVisible();

  await page.getByRole('button', { name: /^Connection: Offline/ }).click();
  await page.getByRole('button', { name: 'Go back online' }).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Connection: Online/ })).toBeVisible({ timeout: 15_000 });

  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/payments');
  // Karak tea 12.00 + 10% service = 13.20: the offline total used the venue's real charges
  await expect(page.getByRole('row', { name: /Cash.*13 dirhams and 20 fils/ }).first()).toBeVisible();
});

test('EINV-1 manager issues a UAE e-invoice (PINT AE) for a business customer', async ({ page }) => {
  await unlock(page, '2222');
  await page.getByRole('button', { name: /^Table 9 Free/ }).click();
  await page.getByRole('button', { name: 'Open ticket' }).click();
  await addItem(page, /^Grilled hammour, /);
  await showTicket(page);
  await page.getByRole('button', { name: /^Pay · / }).click();
  await page.getByRole('tab', { name: 'Card (terminal)' }).click();
  await page.getByRole('button', { name: /^Charge / }).click();
  await expect(page.getByText(/Card approved/)).toBeVisible();

  await login(page, 'Karim · Manager');
  await page.goto('/dashboard/payments');
  await page.getByRole('row', { name: /Table 9/ }).first().click();
  await page.getByRole('button', { name: 'Issue a business invoice' }).click();
  await page.getByRole('textbox', { name: 'Company legal name' }).fill('Gulf Events FZ-LLC');
  await page.getByRole('textbox', { name: 'Company TRN (15 digits)' }).fill('12345');
  await expect(page.getByText('A TRN has 15 digits.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Company TRN (15 digits)' }).fill('100200300400503');
  await page.getByRole('textbox', { name: 'Street and building' }).fill('Khalifa Street 12');
  await page.getByRole('textbox', { name: 'City' }).fill('Abu Dhabi');
  await page.getByRole('radio', { name: /^AUH/ }).click();
  await axe(page, 'business invoice form');
  await page.getByRole('button', { name: 'Issue and send' }).click();
  await expect(page.getByText(/^INV-\d{4}-000001$/)).toBeVisible();
  await expect(page.getByText(/Accepted by the demo ASP/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download XML (PINT AE)' })).toBeVisible();
});
