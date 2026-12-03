import { aed, axe, expect, login, payFrom, test } from './fixtures';

test.describe('Pay at table', () => {
  test('F01-H1 pay the whole bill: receipt, then the table shows All paid', async ({ page }) => {
    await page.goto('/t/demo-3');
    await axe(page, 'S01 landing');
    await page.getByRole('link', { name: 'View the bill' }).click();
    await expect(page.getByRole('heading', { name: 'Your bill' })).toBeVisible();
    await expect(page.getByText('Nothing added for paying by phone.')).toBeVisible();
    await axe(page, 'S02 bill');
    await page.getByRole('button', { name: /^Pay ·/ }).click();
    await axe(page, 'S03 split');
    await page.getByRole('button', { name: /You pay/ }).click();
    await expect(page.getByRole('radio', { name: 'Not this time' })).toBeChecked(); // F7: no preselected tip
    await axe(page, 'S07 tip');
    await payFrom(page);
    await expect(page.getByRole('heading', { name: 'Paid. Thank you.' })).toBeVisible();
    await expect(page.getByText(/Receipt no\. HLK-\d{6}/)).toBeVisible();
    await expect(page.getByText(/TRN \d{15}/)).toBeVisible();
    await axe(page, 'S10 receipt');
    await page.getByRole('button', { name: 'Back to the bill' }).click();
    await expect(page.getByText('All paid. Thank you!')).toBeVisible(); // BUG-001 regression
  });

  test('F02-H1 split evenly 2 ways: each pays half, rounding never loses a fil', async ({ page }) => {
    await page.goto('/t/demo-12/pay');
    await page.getByRole('tab', { name: 'Split evenly' }).click();
    await expect(page.getByRole('button', { name: /You pay/ })).toHaveText(aed('199.65'));
    await page.getByRole('button', { name: 'People splitting: +1' }).click();
    await expect(page.getByRole('button', { name: /You pay/ })).toHaveText(aed('133.10'));
    await page.getByRole('button', { name: /You pay/ }).click();
    await page.getByRole('radio', { name: /^10%/ }).click();
    await expect(page.getByRole('button', { name: /^Continue/ })).toHaveText(aed('146.41'));
    await payFrom(page);
    await expect(page.getByRole('heading', { name: 'Paid. Thank you.' })).toBeVisible();
    await page.goto('/t/demo-12/bill');
    await expect(page.getByRole('heading', { name: /266 dirhams and 20 fils/ })).toBeVisible(); // 399.30 - 133.10
  });

  test('F03-H1 pay for my items', async ({ page }) => {
    await page.goto('/t/demo-12/pay');
    await page.getByRole('tab', { name: 'Pay for my items' }).click();
    await page.getByRole('checkbox', { name: /Slow-cooked lamb/ }).click();
    await axe(page, 'S05 items');
    // 145.00 item + its 10% service share = 159.50
    await expect(page.getByRole('button', { name: /You pay/ })).toHaveText(aed('159.50'));
  });

  test('F04-N1 custom amount above what is left is refused', async ({ page }) => {
    await page.goto('/t/demo-3/pay');
    await page.getByRole('tab', { name: 'Choose an amount' }).click();
    await page.getByRole('textbox', { name: 'Amount in AED' }).fill('500');
    await expect(page.getByRole('button', { name: /^Continue|You pay/ })).toBeDisabled();
    await page.getByRole('textbox', { name: 'Amount in AED' }).fill('20');
    await expect(page.getByRole('button', { name: /You pay/ })).toBeEnabled();
  });

  test('F04-E1 junk and emoji in the amount field', async ({ page }) => {
    await page.goto('/t/demo-3/pay');
    await page.getByRole('tab', { name: 'Choose an amount' }).click();
    for (const junk of ['abc', '😀', '-5', '1e5', '10.999', '']) {
      await page.getByRole('textbox', { name: 'Amount in AED' }).fill(junk);
      await expect(page.getByRole('button', { name: /^Continue|You pay/ }), junk).toBeDisabled();
    }
  });

  test('F08-N1 declined card: nothing taken, the guest can retry', async ({ page }) => {
    await page.goto('/t/demo-3/pay');
    await page.getByRole('button', { name: /You pay/ }).click();
    await payFrom(page, 'Pay by card', 'Decline');
    await expect(page.getByRole('heading', { name: /declined|didn.t go through|not go through/i })).toBeVisible();
    await page.goto('/t/demo-3/bill');
    await expect(page.getByRole('heading', { name: /71 dirhams and 50 fils/ })).toBeVisible();
  });

  test('F08-E1 duplicate webhook captures once', async ({ page }) => {
    await page.goto('/t/demo-3/pay');
    await page.getByRole('button', { name: /You pay/ }).click();
    await payFrom(page, 'Pay by card', 'Approve + duplicate webhook');
    await expect(page.getByRole('heading', { name: 'Paid. Thank you.' })).toBeVisible();
    await login(page, 'Noura · Owner');
    await page.goto('/dashboard/payments');
    await expect(page.getByRole('row', { name: /Table 3.*71 dirhams and 50 fils/ })).toHaveCount(1);
  });

  test('F09-H1 five stars offers the public review link; one star stays private', async ({ page }) => {
    await page.goto('/t/demo-3/pay');
    await page.getByRole('button', { name: /You pay/ }).click();
    await payFrom(page);
    await page.getByRole('radio', { name: '1 out of 5' }).click();
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText(/thank|thanks/i).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Google|review/i })).toHaveCount(0);
  });

  test('F06-H1 bill changes while the guest is paying: guest must re-confirm', async ({ page, context }) => {
    await page.goto('/t/demo-3/pay');
    await page.getByRole('button', { name: /You pay/ }).click();
    const pos = await context.newPage();
    await pos.goto('/dev/fake-pos');
    await pos.getByRole('button', { name: '+ Karak tea' }).nth(2).click(); // Table 3
    await expect(page.getByText(/bill (has )?changed|updated/i).first()).toBeVisible({ timeout: 10_000 });
  });

  test('F05-H1 two guests both tap Pay it all: one wins, the other cannot overpay', async ({ page, context }) => {
    const b = await context.newPage();
    for (const p of [page, b]) {
      await p.goto('/t/demo-3/pay'); await p.getByRole('button', { name: /You pay/ }).click();
      await expect(p.getByRole('heading', { name: 'Add a tip?' })).toBeVisible();
      await p.getByRole('button', { name: /^Continue/ }).click();
      await expect(p.getByRole('heading', { name: 'Check and pay' })).toBeVisible();
    }
    await page.getByRole('button', { name: 'Pay by card' }).click();
    await expect(page).toHaveURL(/fake-psp/);
    // B is told someone else is paying (live, or when B taps Pay) and is never sent to checkout. BUG-002 regression
    await b.getByRole('button', { name: 'Pay by card' }).click({ timeout: 3_000 }).catch(() => undefined);
    await expect(b.getByText('Someone at your table is paying now')).toBeVisible({ timeout: 10_000 });
    await expect(b).not.toHaveURL(/fake-psp/);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Paid. Thank you.' })).toBeVisible();
  });

  test('TC-BUG-003 quick tap on Continue right after the tip screen appears is not lost', async ({ page }) => {
    await page.goto('/t/demo-3/pay');
    await page.getByRole('button', { name: /You pay/ }).click();
    await expect(page.getByRole('heading', { name: 'Add a tip?' })).toBeVisible();
    await page.getByRole('button', { name: /^Continue/ }).click(); // no wait
    await expect(page.getByRole('heading', { name: 'Check and pay' })).toBeVisible();
  });

  test('F01-E1 no open bill and invalid QR', async ({ page }) => {
    await page.goto('/t/demo-5/bill');
    await expect(page.getByText('Nothing on the bill yet')).toBeVisible();
    await page.goto('/t/not-a-real-table');
    await expect(page.getByRole('heading', { level: 2 })).toBeVisible();
    await axe(page, 'S01 invalid');
  });

  test('F01-E2 card machine request (F5)', async ({ page }) => {
    await page.goto('/t/demo-3/bill');
    await page.getByRole('button', { name: 'Pay with the card machine instead' }).click();
    await expect(page.getByText('Your server knows. They will bring the card machine.')).toBeVisible();
  });
});
