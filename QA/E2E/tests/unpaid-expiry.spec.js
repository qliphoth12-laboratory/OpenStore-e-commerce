const { test, expect } = require('@playwright/test');
const {
  addProductToCart,
  cleanupAllCheckoutFixtures,
  cleanupFixture,
  clearBrowserState,
  closeSwal,
  expectOrderSuccess,
  expireFixtureOrder,
  fillCheckoutForm,
  gasRun,
  openCheckout,
  openStorefront,
  prepareFixture,
  submitCheckout,
  successOrderViewUrl,
  waitForGoogleScriptRun
} = require('../helpers/storefront');

// Unpaid hold (site config unpaid_hold_hours): an unpaid order past its deadline is
// cancelled by the same sweep tickSync runs, its stock comes back, order-view says so,
// and the token can no longer upload a slip (ORDER_EXPIRED).
// The fixture backdates created_at instead of waiting hours; it skips when the feature
// is off (0 hours) or still inside the UNPAID_HOLD_SINCE grace window.

test.setTimeout(600_000);

// 1×1 transparent PNG — never stored: the token check rejects it before any Drive write.
const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

let currentRunId = '';

async function openOrderView(page, url) {
  await page.goto(url);
  await page.waitForLoadState('domcontentloaded');
  const frame = await waitForGoogleScriptRun(page);
  await expect(frame.locator('#mainContent')).toBeVisible({ timeout: 120_000 });
  return frame;
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  try {
    await openStorefront(page);
    await cleanupAllCheckoutFixtures(page);
  } finally {
    await page.close();
  }
});

test.beforeEach(async ({ page }) => {
  currentRunId = '';
  await clearBrowserState(page);
  await openStorefront(page);
});

test.afterEach(async ({ page }) => {
  await closeSwal(page);
  if (!currentRunId) return;
  await openStorefront(page).catch(() => {});
  await cleanupFixture(page, currentRunId);
});

test.describe('unpaid order expiry in Chromium', () => {
  test('expired unpaid order is auto-cancelled, restocked and refuses slip upload', async ({ page }) => {
    const fixture = await prepareFixture(page, 'happy-path');
    currentRunId = fixture.runId;

    await addProductToCart(page, fixture.product.title, 2);
    await openCheckout(page);
    await fillCheckoutForm(page);
    await submitCheckout(page);
    await expectOrderSuccess(page);
    const orderViewUrl = await successOrderViewUrl(page);
    const orderToken = new URL(orderViewUrl).searchParams.get('token');
    expect(orderToken).toBeTruthy();

    // Fresh order: unpaid with a payment deadline notice.
    let orderFrame = await openOrderView(page, orderViewUrl);
    await expect(orderFrame.locator('#statusBannerText')).toHaveText('ยังไม่ชำระ');
    const unpaidNotice = (await orderFrame.locator('#statusBannerSub').innerText().catch(() => '')).trim();

    const expired = await expireFixtureOrder(page, fixture.runId);
    test.skip(expired && expired.skip === true, `unpaid hold not testable here: ${expired && expired.error}`);
    expect(expired && expired.ok, `order-expire failed: ${expired && expired.error}`).toBe(true);
    // Feature is on (hold_hours > 0), so the fresh order must have shown its deadline.
    expect(unpaidNotice).toContain('กรุณาชำระเงินภายใน');
    expect(unpaidNotice).toContain('ยกเลิกอัตโนมัติ');
    expect(expired.status).toBe('cancelled');
    expect(expired.product_stock).toBe(fixture.product.stock); // 2 units returned

    // Customer view after the sweep.
    orderFrame = await openOrderView(page, orderViewUrl);
    await expect(orderFrame.locator('#statusBanner')).toHaveClass(/\bcancelled\b/);
    await expect(orderFrame.locator('#statusBannerText')).toHaveText('ยกเลิกแล้ว');
    await expect(orderFrame.locator('#statusBannerSub'))
      .toHaveText('ยกเลิกอัตโนมัติเนื่องจากไม่ได้ชำระเงินภายในเวลาที่กำหนด');

    // The token can no longer move the order back to 'paid'.
    const upload = await gasRun(page, 'uploadSlipRpc', [orderToken, TINY_PNG_BASE64, 'e2e-slip.png', 'image/png']);
    expect(upload.ok).toBe(false);
    expect(upload.code).toBe('ORDER_EXPIRED');
  });
});
