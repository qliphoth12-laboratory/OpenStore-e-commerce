const { test, expect } = require('@playwright/test');
const { loadE2eConfig } = require('../config');
const { waitForGoogleScriptRun } = require('../helpers/storefront');

// Store layout styles (theme.layoutStyle) — every style keeps the same storefront parts working.
// Uses ?layout=x (test override, never saved), so it does not touch the shop's real setting.

const SLOT = { classic: null, cinematic: 'sfAbout', gallery: 'sfAboutBar', night: 'sfHeroProfile' };
const SIZES = [{ width: 375, height: 812 }, { width: 1280, height: 860 }];

function layoutUrl(layout) {
  const base = String(loadE2eConfig().baseUrl || '').replace(/\/+$/, '');
  if (!base) throw new Error('Missing baseUrl. Set it in QA/e2e/e2e.config.local.json or E2E_BASE_URL.');
  return `${base}?page=index&layout=${layout}`;
}

for (const layout of Object.keys(SLOT)) {
  for (const size of SIZES) {
    test(`layout ${layout} @ ${size.width}px — profile slot, cards, details, cart, no overflow`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto(layoutUrl(layout));
      const frame = await waitForGoogleScriptRun(page);
      await frame.locator('.product-card').first().waitFor({ state: 'visible' });

      await expect(frame.locator('html')).toHaveAttribute('data-layout', layout);
      const slotId = await frame.locator('aside.profile-sidebar').evaluate((el) => {
        const slot = el.closest('.sfl-slot');
        return slot ? slot.id : null;
      });
      expect(slotId).toBe(SLOT[layout]);

      const overflow = await frame.locator('html').evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);

      // product details still open from the card button
      const details = frame.locator('.product-card:not(.oos) [data-details]').first();
      await details.scrollIntoViewIfNeeded();
      await details.click();
      await expect(frame.locator('#productDetailsModal')).toBeVisible();
      // Bootstrap ignores hide() while the modal is still fading in — retry the close click
      await expect(async () => {
        await frame.locator('#productDetailsModal .pdm-close, #productDetailsModal [data-bs-dismiss="modal"]').first().click({ timeout: 3000 });
        await expect(frame.locator('#productDetailsModal')).toBeHidden({ timeout: 3000 });
      }).toPass({ timeout: 30000 });

      // cart opens from the header button (not covered by the floating header)
      await frame.locator('button[data-bs-target="#cartModal"]').first().click();
      await expect(frame.locator('#cartModal')).toBeVisible();
    });
  }
}

test('switching styles through the preview bridge restores the profile to its original place', async ({ page }) => {
  await page.goto(layoutUrl('classic'));
  const frame = await waitForGoogleScriptRun(page);
  await frame.locator('.product-card').first().waitFor({ state: 'visible' });
  const result = await frame.locator('html').evaluate(() => {
    const aside = document.querySelector('aside.profile-sidebar');
    const container = aside.parentElement;
    const seen = [];
    ['night', 'cinematic', 'gallery', 'classic'].forEach((style) => {
      applyLayoutStyle(style, SHOP.theme);
      seen.push((aside.closest('.sfl-slot') || {}).id || 'orig');
    });
    return { seen, back: aside.parentElement === container };
  });
  expect(result.seen).toEqual(['sfHeroProfile', 'sfAbout', 'sfAboutBar', 'orig']);
  expect(result.back).toBe(true);
});
