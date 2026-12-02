const { test, expect } = require('@playwright/test');
const {
  addProductToCart,
  cleanupAllCheckoutFixtures,
  cleanupFixture,
  clearBrowserState,
  closeSwal,
  expectOrderSuccess,
  fillCheckoutForm,
  openCheckout,
  openStorefront,
  prepareFixture,
  restorePaymentConfig,
  setPaymentModeFixture,
  submitCheckout,
  successOrderViewUrl,
  waitForGoogleScriptRun
} = require('../helpers/storefront');

// payment_mode 'custom_qr': the shop uploads its own QR image, which carries no amount.
// order-view must show that image (not a generated PromptPay QR), hide the PromptPay
// number and "โอนพอดียอดรวม" hint, and warn the customer to type the exact total.
//
// This switches the WHOLE shop's payment config for about a minute (the fixture backs it
// up and restores it in afterEach / the next cleanup-all). Real customers opening an order
// during the run would see the test QR, so it only runs with E2E_ALLOW_PAYMENT_CONFIG=1.

test.setTimeout(600_000);

const allowed = process.env.E2E_ALLOW_PAYMENT_CONFIG === '1';
let currentRunId = '';
let paymentChanged = false;

test.beforeAll(async ({ browser }) => {
  if (!allowed) return;
  const page = await browser.newPage();
  try {
    await openStorefront(page);
    await cleanupAllCheckoutFixtures(page); // also restores a payment backup left by a failed run
  } finally {
    await page.close();
  }
});

test.beforeEach(async ({ page }) => {
  currentRunId = '';
  paymentChanged = false;
  await clearBrowserState(page);
  await openStorefront(page);
});

test.afterEach(async ({ page }) => {
  await closeSwal(page);
  if (!currentRunId && !paymentChanged) return;
  await openStorefront(page).catch(() => {});
  if (paymentChanged) {
    const restored = await restorePaymentConfig(page);
    expect(restored.restored).toBe(true);
  }
  if (currentRunId) await cleanupFixture(page, currentRunId);
});

test.describe('order-view payment with an uploaded QR (custom_qr) in Chromium', () => {
  test.skip(!allowed, 'changes the shop payment config; set E2E_ALLOW_PAYMENT_CONFIG=1 to run');

  test('custom QR image is shown with a type-the-amount warning instead of PromptPay', async ({ page }) => {
    const fixture = await prepareFixture(page, 'happy-path');
    currentRunId = fixture.runId;

    await addProductToCart(page, fixture.product.title, 1);
    await openCheckout(page);
    await fillCheckoutForm(page);
    await submitCheckout(page);
    await expectOrderSuccess(page);
    const orderViewUrl = await successOrderViewUrl(page);

    const mode = await setPaymentModeFixture(page, 'custom_qr');
    paymentChanged = true;

    await page.goto(orderViewUrl);
    await page.waitForLoadState('domcontentloaded');
    const frame = await waitForGoogleScriptRun(page);
    await expect(frame.locator('#mainContent')).toBeVisible({ timeout: 120_000 });
    await expect(frame.locator('#paymentPanel')).toBeVisible();

    await expect(frame.locator('#payPanelTitle')).toHaveText('สแกน QR เพื่อชำระเงิน');
    await expect(frame.locator('#payAmountHint')).toBeHidden();
    const warn = frame.locator('#customQrAmountWarn');
    await expect(warn).toBeVisible();
    await expect(warn).toContainText('ไม่ได้ระบุยอดเงิน');
    await expect(frame.locator('#customQrAmount')).toHaveText(/฿\s?500/);

    // The uploaded image itself (plain or over the background), not a generated QR.
    const qrImg = frame.locator('#paymentPanel img[alt="QR สำหรับชำระเงิน"]').first();
    await expect(qrImg).toBeAttached({ timeout: 30_000 });
    expect(await qrImg.getAttribute('src')).toBe(mode.custom_qr_url);

    // The PromptPay number is hidden: the uploaded QR may belong to another account.
    await expect(frame.locator('#payInfoNumberRow')).toBeHidden();
  });
});
