'use strict';
// Per-combination (SKU) stock and weight: which stock cell a selection draws from
// at checkout / restore (code.gs), and the storefront's availability display
// (index.html + edit-store.html must agree with the backend).
//
// Run: node variant-stock.test.js   (or `npm test`)

const assert = require('assert');
const F = require('./variant-fixtures');
const { createRunner, eq } = require('./lib/runner');
const { loadVariantBackend } = require('./lib/loadBackend');
const { loadStorefrontPages } = require('./lib/loadVariantFrontends');

const be = loadVariantBackend();
const stores = loadStorefrontPages();
const r = createRunner('variant stock / weight — backend + storefront');

function pinfoOf(product) {
  const p = F.clone(product);
  return { prodStock: p.stock, variants: p.variants, skus: p.variant_skus || null };
}
function stock(product, sel) { return be.resolveVariantSku_(product, sel).stock; }

// Backend and both storefront copies must report the same stock + weight.
function expectSku(product, sel, expected) {
  const b = be.resolveVariantSku_(product, sel);
  assert.strictEqual(b.stock, expected.stock, 'code.gs stock ' + JSON.stringify(sel));
  if (expected.weight !== undefined) assert.strictEqual(b.weight_grams, expected.weight, 'code.gs weight ' + JSON.stringify(sel));
  if (expected.source) assert.strictEqual(b.stock_source, expected.source, 'code.gs source');
  stores.forEach(({ name, ctx }) => {
    const f = ctx.resolveVariantSku(product, sel);
    eq(f, b, name + ' resolveVariantSku ' + JSON.stringify(sel));
    assert.strictEqual(ctx._getEffectiveStock(product, sel), expected.stock, name + ' _getEffectiveStock');
  });
}

r.section('18. SKU stock is per combination (the overselling case)');
r.test('S/Brown = 0 even though S/Black = 3 and Brown has stock in other sizes', () => {
  expectSku(F.shoeSetAdd, { Size: 'S', Color: 'Brown' }, { stock: 0, source: 'sku' });
  expectSku(F.shoeSetAdd, { Size: 'S', Color: 'Black' }, { stock: 3, source: 'sku' });
  expectSku(F.shoeSetAdd, { Size: 'M', Color: 'Brown' }, { stock: 5 });
});
r.test('unlimited SKU (-1)', () => expectSku(F.shoeSetAdd, { Size: 'L', Color: 'Black' }, { stock: -1 }));
r.test('product-level stock is ignored for SKU products', () => {
  const p = Object.assign(F.clone(F.shoeSetAdd), { stock: 999 });
  expectSku(p, { Size: 'S', Color: 'Brown' }, { stock: 0 });
});
r.test('legacy option stock is ignored once SKUs exist', () => {
  const p = F.clone(F.shoeSetAdd);
  p.variants[1].options[1].stock = 50;
  expectSku(p, { Size: 'S', Color: 'Brown' }, { stock: 0, source: 'sku' });
});

r.section('19. missing combination fails closed');
r.test('combination absent from the SKU map has stock 0', () => {
  const p = F.clone(F.shoeSetAdd);
  delete p.variant_skus['Color=Brown|Size=M'];
  expectSku(p, { Size: 'M', Color: 'Brown' }, { stock: 0, source: 'sku' });
});
r.test('SKU entry without stock / with garbage stock reads as 0', () => {
  const p = F.clone(F.shoeSetAdd);
  p.variant_skus['Color=Brown|Size=M'] = {};
  expectSku(p, { Size: 'M', Color: 'Brown' }, { stock: 0 });
  p.variant_skus['Color=Brown|Size=M'] = { stock: 'abc' };
  expectSku(p, { Size: 'M', Color: 'Brown' }, { stock: 0 });
});

r.section('20. legacy products keep pre-SKU behaviour');
r.test('single group: option stock', () => {
  expectSku(F.legacySingleGroup, { Size: 'S' }, { stock: 50, source: 'legacy_option' });
  expectSku(F.legacySingleGroup, { Size: 'M' }, { stock: 0 });
  expectSku(F.legacySingleGroup, { Size: 'L' }, { stock: -1 });
});
r.test('two groups: last selected group with stock wins', () => {
  expectSku(F.legacyTwoGroups, { Size: 'L', Color: 'Red' }, { stock: 10, source: 'legacy_option' });
  expectSku(F.legacyTwoGroups, { Size: 'M', Color: 'Blue' }, { stock: 0 });
});
r.test('options without stock fall back to product stock', () => {
  const p = F.clone(F.legacySingleGroup);
  p.variants[0].options.forEach((o) => { delete o.stock; });
  p.stock = 4;
  expectSku(p, { Size: 'S' }, { stock: 4, source: 'product' });
});
r.test('_resolveStockTarget_ points at the legacy option cell', () => {
  const t = be._resolveStockTarget_(pinfoOf(F.legacyTwoGroups), { Size: 'L', Color: 'Red' });
  eq(t, { type: 'variant', key: 'Color=Red|Size=L', gIdx: 1, oIdx: 0, effStock: 10 });
});

r.section('21. no variants → product stock');
r.test('product.stock and missing stock = unlimited', () => {
  expectSku(F.noVariant, {}, { stock: 9, weight: 120, source: 'product' });
  const p = Object.assign(F.clone(F.noVariant), { stock: undefined });
  expectSku(p, {}, { stock: -1 });
  const t = be._resolveStockTarget_({ prodStock: 9, variants: [], skus: null }, {});
  eq(t, { type: 'product', key: '', gIdx: -1, oIdx: -1, effStock: 9 });
});

r.section('22. stock targets for checkout / restore aggregation');
r.test('same combination → same target id; different combinations → different ids', () => {
  const pinfo = pinfoOf(F.shoeSetAdd);
  const a = be._resolveStockTarget_(pinfo, { Size: 'S', Color: 'Black' });
  const b = be._resolveStockTarget_(pinfo, { Color: 'Black', Size: 'S' });
  const c = be._resolveStockTarget_(pinfo, { Size: 'S', Color: 'Brown' });
  assert.strictEqual(a.type, 'sku');
  assert.strictEqual(be._stockTargetId_('p1', a), be._stockTargetId_('p1', b));
  assert.notStrictEqual(be._stockTargetId_('p1', a), be._stockTargetId_('p1', c));
  assert.notStrictEqual(be._stockTargetId_('p1', a), be._stockTargetId_('p2', a));
});
r.test('legacy two-group lines sharing the last option share one target (old behaviour)', () => {
  const pinfo = pinfoOf(F.legacyTwoGroups);
  const a = be._resolveStockTarget_(pinfo, { Size: 'M', Color: 'Red' });
  const b = be._resolveStockTarget_(pinfo, { Size: 'L', Color: 'Red' });
  assert.strictEqual(be._stockTargetId_('p', a), be._stockTargetId_('p', b));
});
r.test('deducting two lines of one SKU is cumulative and leaves other SKUs alone', () => {
  const pinfo = pinfoOf(F.shoeSetAdd);
  const t = be._resolveStockTarget_(pinfo, { Size: 'M', Color: 'Brown' });
  [2, 1].forEach((qty) => {
    be._setStockTargetValue_(pinfo, t, Math.max(0, be._getStockTargetValue_(pinfo, t) - qty));
  });
  assert.strictEqual(pinfo.skus['Color=Brown|Size=M'].stock, 2);
  assert.strictEqual(pinfo.skus['Color=Black|Size=M'].stock, 2);
  assert.strictEqual(pinfo.skus['Color=Black|Size=M'].weight_grams, 700, 'other SKU fields kept');
});
r.test('setting a SKU keeps its price / weight', () => {
  const pinfo = pinfoOf(F.shoeSkuOverride);
  const t = be._resolveStockTarget_(pinfo, { Size: 'S', Color: 'Black' });
  be._setStockTargetValue_(pinfo, t, 1);
  eq(pinfo.skus['Color=Black|Size=S'], { stock: 1, price: 90 });
});
r.test('legacy option and product targets read / write their own cells', () => {
  const legacy = pinfoOf(F.legacySingleGroup);
  const lt = be._resolveStockTarget_(legacy, { Size: 'S' });
  be._setStockTargetValue_(legacy, lt, be._getStockTargetValue_(legacy, lt) - 5);
  assert.strictEqual(legacy.variants[0].options[0].stock, 45);
  const plainP = { prodStock: 9, variants: [], skus: null };
  const pt = be._resolveStockTarget_(plainP, {});
  be._setStockTargetValue_(plainP, pt, 8);
  assert.strictEqual(plainP.prodStock, 8);
});

r.section('23. weight: SKU → option → product, identical on storefront');
r.test('SKU weight wins (M/Black = 700)', () => expectSku(F.shoeSetAdd, { Size: 'M', Color: 'Black' }, { stock: 2, weight: 700 }));
r.test('no SKU weight → last option with weight (M/Brown = Size M 550)', () => {
  expectSku(F.shoeSetAdd, { Size: 'M', Color: 'Brown' }, { stock: 5, weight: 550 });
});
r.test('legacy: last option with weight > 0 wins (M/Red = 200), 0 is skipped (M/Blue = 100)', () => {
  expectSku(F.legacyTwoGroups, { Size: 'M', Color: 'Red' }, { stock: 10, weight: 200 });
  expectSku(F.legacyTwoGroups, { Size: 'M', Color: 'Blue' }, { stock: 0, weight: 100 });
});
r.test('nothing weighted → product weight', () => expectSku(F.addOnly, { Color: 'Black', Wrap: 'No' }, { stock: 4, weight: 250 }));
r.test('storefront getSelectedVariantWeight: variant weight or null for product fallback', () => {
  stores.forEach(({ name, ctx }) => {
    assert.strictEqual(ctx.getSelectedVariantWeight(F.shoeSetAdd, { Size: 'M', Color: 'Black' }), 700, name);
    assert.strictEqual(ctx.getSelectedVariantWeight(F.legacyTwoGroups, { Size: 'M', Color: 'Blue' }), 100, name);
    assert.strictEqual(ctx.getSelectedVariantWeight(F.noVariant, {}), null, name);
    const unweighted = Object.assign(F.clone(F.addOnly), { weight_grams: 0 });
    assert.strictEqual(ctx.getSelectedVariantWeight(unweighted, { Color: 'Black', Wrap: 'No' }), null, name);
  });
});

r.section('24. storefront sold-out state (index.html = edit-store.html = backend)');
r.test('_isProductOutOfStock: some SKU in stock → false', () => {
  stores.forEach(({ name, ctx }) => assert.strictEqual(ctx._isProductOutOfStock(F.shoeSetAdd), false, name));
});
r.test('_isProductOutOfStock: every SKU 0 → true; one unlimited SKU → false', () => {
  const p = F.clone(F.shoeSetAdd);
  Object.keys(p.variant_skus).forEach((k) => { p.variant_skus[k].stock = 0; });
  stores.forEach(({ name, ctx }) => assert.strictEqual(ctx._isProductOutOfStock(p), true, name));
  p.variant_skus['Color=Brown|Size=L'].stock = -1;
  stores.forEach(({ name, ctx }) => assert.strictEqual(ctx._isProductOutOfStock(p), false, name));
});
r.test('_isProductOutOfStock: legacy and no-variant products', () => {
  const sold = F.clone(F.legacySingleGroup);
  sold.variants[0].options.forEach((o) => { o.stock = 0; });
  stores.forEach(({ name, ctx }) => {
    assert.strictEqual(ctx._isProductOutOfStock(F.legacySingleGroup), false, name);
    assert.strictEqual(ctx._isProductOutOfStock(sold), true, name);
    assert.strictEqual(ctx._isProductOutOfStock(F.noVariant), false, name);
    assert.strictEqual(ctx._isProductOutOfStock(Object.assign({}, F.noVariant, { stock: 0 })), true, name);
  });
});
r.test('partial selection aggregates matching SKUs (S → 3, Brown → 6, Black → unlimited)', () => {
  expectSku(F.shoeSetAdd, { Size: 'S' }, { stock: 3 });
  expectSku(F.shoeSetAdd, { Color: 'Brown' }, { stock: 6 });
  expectSku(F.shoeSetAdd, { Color: 'Black' }, { stock: -1 });
  expectSku(F.shoeSetAdd, {}, { stock: -1 });
});

r.section('25. option buttons and default selection');
r.test('with S selected: Brown is "oos_combo" (sold out for S, available in M/L)', () => {
  stores.forEach(({ name, ctx }) => {
    assert.strictEqual(ctx._variantOptionState(F.shoeSetAdd, { Size: 'S', Color: 'Black' }, 'Color', 'Brown'), 'oos_combo', name);
    assert.strictEqual(ctx._variantOptionState(F.shoeSetAdd, { Size: 'S', Color: 'Black' }, 'Color', 'Black'), 'ok', name);
    assert.strictEqual(ctx._variantOptionState(F.shoeSetAdd, { Size: 'M', Color: 'Black' }, 'Color', 'Brown'), 'ok', name);
  });
});
r.test('option sold out in every combination is "oos" (disabled)', () => {
  stores.forEach(({ name, ctx }) => {
    assert.strictEqual(ctx._variantOptionState(F.addOnly, { Color: 'Black', Wrap: 'No' }, 'Color', 'Brown'), 'oos', name);
    assert.strictEqual(ctx._variantOptionState(F.legacySingleGroup, { Size: 'S' }, 'Size', 'M'), 'oos', name);
  });
});
r.test('default selection = first in-stock combination', () => {
  const p = F.clone(F.shoeSetAdd);
  p.variant_skus['Color=Black|Size=S'].stock = 0; // S/Black and S/Brown both sold out
  stores.forEach(({ name, ctx }) => {
    eq(ctx._firstAvailableVariantSelection(F.shoeSetAdd, null), { Size: 'S', Color: 'Black' }, name);
    eq(ctx._firstAvailableVariantSelection(p, null), { Size: 'M', Color: 'Black' }, name);
  });
});
r.test('jump target when clicking a sold-out combination keeps the clicked option', () => {
  stores.forEach(({ name, ctx }) => {
    eq(ctx._firstAvailableVariantSelection(F.shoeSetAdd, { Color: 'Brown' }), { Size: 'M', Color: 'Brown' }, name);
  });
});
r.test('nothing in stock → null', () => {
  const p = F.clone(F.addOnly);
  Object.keys(p.variant_skus).forEach((k) => { p.variant_skus[k].stock = 0; });
  stores.forEach(({ name, ctx }) => assert.strictEqual(ctx._firstAvailableVariantSelection(p, null), null, name));
});
r.test('add groups render with price_mode preserved by normalizeVariant', () => {
  stores.forEach(({ name, ctx }) => {
    assert.strictEqual(ctx.normalizeVariant(F.shoeSetAdd.variants[1], 100).price_mode, 'add', name);
    assert.strictEqual(ctx.normalizeVariant(F.legacyTwoGroups.variants[0], 100).price_mode, undefined, name);
  });
});
r.test('option button price follows the current picks (set = full price, add = extra over cheapest)', () => {
  const sizeG = F.shoeSetAdd.variants[0], colorG = F.shoeSetAdd.variants[1];
  stores.forEach(({ name, ctx }) => {
    // Brown chosen: Size buttons include the +20 the customer will actually pay
    eq(ctx._variantOptionPriceLabel(F.shoeSetAdd, { Size: 'M', Color: 'Brown' }, sizeG, 'S'), { mode: 'set', amount: 120 }, name);
    eq(ctx._variantOptionPriceLabel(F.shoeSetAdd, { Size: 'M', Color: 'Brown' }, colorG, 'Brown'), { mode: 'add', amount: 20 }, name);
    eq(ctx._variantOptionPriceLabel(F.shoeSetAdd, { Size: 'M', Color: 'Brown' }, colorG, 'Black'), { mode: 'add', amount: 0 }, name);
  });
});
r.test('option button price uses SKU special prices (no stale formula price)', () => {
  const sizeG = F.shoeSkuOverride.variants[0], colorG = F.shoeSkuOverride.variants[1];
  stores.forEach(({ name, ctx }) => {
    // S/Black is overridden to 90 → the S button says 90, not the formula 100
    eq(ctx._variantOptionPriceLabel(F.shoeSkuOverride, { Size: 'M', Color: 'Black' }, sizeG, 'S'), { mode: 'set', amount: 90 }, name);
    // with S picked, Brown (120) costs 30 more than Black (90), not the formula +20
    eq(ctx._variantOptionPriceLabel(F.shoeSkuOverride, { Size: 'S', Color: 'Black' }, colorG, 'Brown'), { mode: 'add', amount: 30 }, name);
    eq(ctx._variantOptionPriceLabel(F.shoeSkuOverride, { Size: 'L', Color: 'Black' }, colorG, 'Brown'), { mode: 'add', amount: 799 }, name);
  });
});
r.test('storefront calcVariantPrice uses the shared resolver', () => {
  stores.forEach(({ name, ctx }) => {
    assert.strictEqual(ctx.calcVariantPrice(F.shoeSetAdd, { Size: 'M', Color: 'Brown' }), 170, name);
    assert.strictEqual(ctx.calcVariantPrice(F.legacyTwoGroups, { Size: 'M', Color: 'Red' }), 150, name);
  });
});

r.done();
