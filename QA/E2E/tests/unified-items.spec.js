const { test, expect } = require('@playwright/test');
const {
  addProductToCart,
  addProductVariantToCart,
  cleanupUnifiedItemsFixture,
  clearBrowserState,
  closeSwal,
  expectOrderSuccess,
  fillCheckoutForm,
  inspectUnifiedItemsFixture,
  openCart,
  openStorefront,
  prepareUnifiedItemsFixture,
  submitCheckout,
  successOrderViewUrl,
  waitForGoogleScriptRun
} = require('../helpers/storefront');

// Promotions and gift rules saved in the unified shape (target_type 'items',
// condition_type 'required_items') instead of the legacy required_products /
// required_variants shapes. Covers:
//   - near-miss cards per missing item ("เพิ่มอีก N ชิ้น")
//   - a whole-product target/condition entry labelled "ทุกตัวเลือก"
//   - a whole-product requirement counting every variant of the product together
//   - one discount applied to every variant line of a whole-product target

test.setTimeout(600_000);

let currentFixture = null;

async function expectMoney(locator, expectedAmount) {
  await expect(locator).toBeVisible();
  await expect.poll(async () => {
    const text = (await locator.innerText()).replace(/,/g, '');
    const match = text.match(/\d+(?:\.\d+)?/);
    if (!match) return NaN;
    const sign = text.slice(0, match.index).includes('-') ? -1 : 1;
    return sign * Number(match[0]);
  }).toBe(expectedAmount);
}

function cartRow(frame, title, variantLabel = '') {
  let row = frame.locator('#cartBody .cart-order-row').filter({ hasText: title });
  if (variantLabel) row = row.filter({ hasText: new RegExp(`Size:\\s*${variantLabel}`) });
  return row.first();
}

async function closeCart(frame) {
  await frame.locator('#cartModal .btn-close').click();
  await expect(frame.locator('#cartModal')).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  currentFixture = null;
  await clearBrowserState(page);
  await openStorefront(page);
});

test.afterEach(async ({ page }) => {
  await closeSwal(page);
  if (!currentFixture) return;
  await openStorefront(page).catch(() => {});
  await cleanupUnifiedItemsFixture(page, currentFixture);
  currentFixture = null;
});

test.describe('unified item targets and required_items conditions in Chromium', () => {
  test('near-miss, whole-product matching and checkout totals use the unified shapes', async ({ page }) => {
    const prepared = await prepareUnifiedItemsFixture(page);
    currentFixture = prepared.fixture;
    const { products, promotion, gift, expected } = prepared;

    // Step 1 — P×1 + V/S×1: promotion needs one more P and one V/M; gift needs two more V.
    await addProductToCart(page, products.p.title, 1);
    await addProductVariantToCart(page, products.v.title, 'S', 1);
    await openCart(page);
    const frame = await waitForGoogleScriptRun(page);

    const nearPromo = frame.locator('#cartPromoPreview .cart-gift-section.is-near .cart-promo-row')
      .filter({ hasText: promotion.name });
    await expect(nearPromo).toHaveCount(1, { timeout: 120_000 });
    await expect(nearPromo).toContainText('เพิ่มสินค้าต่อไปนี้ให้ครบ');
    const missingCards = nearPromo.locator('.cart-promo-product').filter({ hasText: 'เพิ่มอีก 1 ชิ้น' });
    await expect(missingCards).toHaveCount(2);
    await expect(missingCards.filter({ hasText: products.p.title })).toHaveCount(1);
    await expect(missingCards.filter({ hasText: products.v.title })).toContainText(/Size:\s*M/);
    // Whole-product target: the card for V carries "ทุกตัวเลือก" instead of a variant chip.
    const targetCard = nearPromo.locator('.cart-promo-products.is-target .cart-promo-product')
      .filter({ hasText: products.v.title });
    await expect(targetCard).toContainText('ทุกตัวเลือก');

    const nearGift = frame.locator('#cartGiftPreview .cart-gift-section.is-near .cart-promo-row')
      .filter({ hasText: gift.name });
    await expect(nearGift).toHaveCount(1, { timeout: 120_000 });
    const giftMissing = nearGift.locator('.cart-promo-product').filter({ hasText: products.v.title });
    await expect(giftMissing).toContainText('เพิ่มอีก 2 ชิ้น');
    await expect(giftMissing).toContainText('ทุกตัวเลือก');

    // The preview RPC itself must answer in the unified shape.
    const nearShape = await frame.evaluate((promotionId) => {
      const preview = window._promoPreviewLastResult || {};
      const row = (preview.near || []).find((item) => String(item.promotion_id) === promotionId) || {};
      return {
        nearType: row.near && row.near.type,
        conditionType: row.condition && row.condition.condition_type,
        targetType: row.target && row.target.target_type
      };
    }, String(promotion.id));
    expect(nearShape).toEqual({ nearType: 'required_items', conditionType: 'required_items', targetType: 'items' });

    // Step 2 — P×2 + V/S×2 + V/M×1: both conditions met; V/S counts toward the
    // whole-product gift requirement together with V/M (1 + 2 = 3).
    await closeCart(frame);
    await addProductToCart(page, products.p.title, 1);
    await addProductVariantToCart(page, products.v.title, 'M', 1);
    await addProductVariantToCart(page, products.v.title, 'S', 1);
    await openCart(page);

    const earnedPromo = frame.locator('#cartPromoPreview .cart-gift-section.is-earned .cart-promo-row')
      .filter({ hasText: promotion.name });
    await expect(earnedPromo).toHaveCount(1, { timeout: 120_000 });
    await expect(earnedPromo).not.toHaveClass(/\bis-outpriced\b/);
    await expect(frame.locator('#cartPromoPreview .cart-gift-section.is-near .cart-promo-row')
      .filter({ hasText: promotion.name })).toHaveCount(0);

    const earnedGift = frame.locator('#cartGiftPreview .cart-gift-section.is-earned .cart-promo-row')
      .filter({ hasText: gift.name });
    await expect(earnedGift).toHaveCount(1, { timeout: 120_000 });
    await expect(earnedGift).toContainText(`รับฟรี ×${gift.qty}`);

    // Whole-product target → the same 50 discount on both variant lines, none on P.
    const lines = [
      { title: products.v.title, variant: 'S', qty: 2, base: products.v.price_s, final: products.v.price_s - promotion.discount },
      { title: products.v.title, variant: 'M', qty: 1, base: products.v.price_m, final: products.v.price_m - promotion.discount }
    ];
    for (const line of lines) {
      const row = cartRow(frame, line.title, line.variant);
      await expect(row).toBeVisible();
      await expect(row.locator('.cart-qty-value')).toHaveText(String(line.qty));
      await expectMoney(row.locator('.clp-orig'), line.base);
      await expectMoney(row.locator('.clp-now'), line.final);
      await expectMoney(row.locator('.cart-price-sub strong'), line.final * line.qty);
      await expect(row.locator('.cart-promo-badge')).toContainText(promotion.name);
    }
    const plainRow = cartRow(frame, products.p.title);
    await expect(plainRow.locator('.cart-qty-value')).toHaveText('2');
    await expect(plainRow.locator('.cart-promo-badge')).toHaveCount(0);
    await expectMoney(plainRow.locator('.cart-price-sub strong'), products.p.price * 2);
    await expectMoney(frame.locator('#cartTotal'), expected.subtotal);

    // Checkout confirm modal and submit.
    await frame.locator('#btnCheckout').click();
    await expect(frame.locator('#orderConfirmModal')).toBeVisible();
    await expect(frame.locator('#ocmItems .ocm-item')).toHaveCount(3);
    await expect(frame.locator('#ocmGiftList .ocm-gift-row').filter({ hasText: gift.name }))
      .toContainText(`×${gift.qty}`);
    await expectMoney(frame.locator('#ocmSubtotal'), expected.subtotal);
    await expectMoney(frame.locator('#ocmShippingFeeDisplay'), expected.shipping_fee);
    await expectMoney(frame.locator('#ocmTotal'), expected.total);

    await fillCheckoutForm(page);
    await submitCheckout(page);
    await expectOrderSuccess(page);
    const orderViewUrl = await successOrderViewUrl(page);

    const inspection = await inspectUnifiedItemsFixture(page, prepared.fixture);
    expect(inspection.order_ids).toHaveLength(1);
    expect(inspection.product_stock).toEqual(expected.product_stock);
    expect(inspection.gift_stock).toBe(expected.gift_stock);

    // Persisted order matches what the customer confirmed.
    await page.goto(orderViewUrl);
    await page.waitForLoadState('domcontentloaded');
    const orderFrame = await waitForGoogleScriptRun(page);
    await expect(orderFrame.locator('#mainContent')).toBeVisible({ timeout: 120_000 });
    await expect(orderFrame.locator('#itemsBody tr')).toHaveCount(3);
    await expectMoney(orderFrame.locator('#subtotalVal'), expected.subtotal);
    await expectMoney(orderFrame.locator('#shippingFeeVal'), expected.shipping_fee);
    await expectMoney(orderFrame.locator('#totalVal'), expected.total);
    await expect(orderFrame.locator('#customerGiftsList > div').filter({ hasText: gift.name }))
      .toContainText(new RegExp(`×\\s*${gift.qty}`));
  });
});
