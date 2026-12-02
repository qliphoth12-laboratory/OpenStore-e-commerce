'use strict';
// Variant unit pricing: price_mode 'set' / 'add', SKU price overrides and the
// legacy last-group-wins behaviour. Every case runs against code.gs AND every
// frontend mirror (index, edit-store, product, promotion) so the copies cannot drift.
//
// Run: node variant-pricing.test.js   (or `npm test`)

const assert = require('assert');
const F = require('./variant-fixtures');
const { createRunner, eq } = require('./lib/runner');
const { loadVariantBackend } = require('./lib/loadBackend');
const { loadResolverPages } = require('./lib/loadVariantFrontends');

const be = loadVariantBackend();
const pages = loadResolverPages();
const r = createRunner('variant pricing — backend + frontend mirrors');

// Assert one selection prices to `expected` everywhere.
function expectPrice(product, sel, expected) {
  const backend = be.computeVariantUnitPrice_(product, sel);
  assert.strictEqual(backend, expected, 'code.gs computeVariantUnitPrice_ ' + JSON.stringify(sel));
  pages.forEach(({ name, ctx }) => {
    assert.strictEqual(ctx.computeVariantUnitPrice(product, sel), expected,
      name + ' computeVariantUnitPrice ' + JSON.stringify(sel));
  });
}

r.section('1. single "set" group');
r.test('S / M / L price 100 / 150 / 200', () => {
  const p = { price: 100, variants: [F.shoeSetAdd.variants[0]] };
  expectPrice(p, { Size: 'S' }, 100);
  expectPrice(p, { Size: 'M' }, 150);
  expectPrice(p, { Size: 'L' }, 200);
});

r.section('2. "set" + "add"');
r.test('M + Brown = 150 + 20 = 170', () => expectPrice(F.shoeSetAdd, { Size: 'M', Color: 'Brown' }, 170));
r.test('S + Black (+0) = 100', () => expectPrice(F.shoeSetAdd, { Size: 'S', Color: 'Black' }, 100));
r.test('L + Brown = 220', () => expectPrice(F.shoeSetAdd, { Size: 'L', Color: 'Brown' }, 220));
r.test('selection key order does not matter', () => {
  expectPrice(F.shoeSetAdd, { Color: 'Brown', Size: 'M' }, 170);
});
r.test('group order in the product does not matter ("add" group listed first)', () => {
  const p = Object.assign({}, F.shoeSetAdd, { variants: [F.shoeSetAdd.variants[1], F.shoeSetAdd.variants[0]] });
  expectPrice(p, { Size: 'M', Color: 'Brown' }, 170);
});
r.test('Thai group / option names', () => {
  expectPrice(F.thaiSetAdd, { 'ไซส์': 'M', 'สี': 'น้ำตาล' }, 170);
  expectPrice(F.thaiSetAdd, { 'ไซส์': 'S', 'สี': 'ดำ' }, 100);
});

r.section('3. "add" only — product.price is the base');
r.test('base 500: Black/No = 500, Brown/No = 520', () => {
  expectPrice(F.addOnly, { Color: 'Black', Wrap: 'No' }, 500);
  expectPrice(F.addOnly, { Color: 'Brown', Wrap: 'No' }, 520);
});

r.section('4. two "add" groups sum');
r.test('Brown (+20) + Wrap Yes (+15) = 535', () => expectPrice(F.addOnly, { Color: 'Brown', Wrap: 'Yes' }, 535));

r.section('5. Brand (set) + Size (add) + Color (add)');
r.test('B + L + Brown = 2000 + 100 + 20 = 2120', () => {
  expectPrice(F.brandSizeColor, { Brand: 'B', Size: 'L', Color: 'Brown' }, 2120);
});
r.test('A + S + Black = 1000', () => expectPrice(F.brandSizeColor, { Brand: 'A', Size: 'S', Color: 'Black' }, 1000));
r.test('A + M + Brown = 1070', () => expectPrice(F.brandSizeColor, { Brand: 'A', Size: 'M', Color: 'Brown' }, 1070));

r.section('6. SKU price override');
r.test('override replaces the formula (S/Black 100 → 90, L/Brown 220 → 999)', () => {
  expectPrice(F.shoeSkuOverride, { Size: 'S', Color: 'Black' }, 90);
  expectPrice(F.shoeSkuOverride, { Size: 'L', Color: 'Brown' }, 999);
});
r.test('combinations without an override keep the formula', () => {
  expectPrice(F.shoeSkuOverride, { Size: 'M', Color: 'Brown' }, 170);
});
r.test('override ignored for partial selections and for non-positive values', () => {
  expectPrice(F.shoeSkuOverride, { Size: 'S' }, 100);
  const p = F.clone(F.shoeSetAdd);
  p.variant_skus['Color=Black|Size=S'].price = 0;
  expectPrice(p, { Size: 'S', Color: 'Black' }, 100);
  p.variant_skus['Color=Black|Size=S'].price = '';
  expectPrice(p, { Size: 'S', Color: 'Black' }, 100);
});

r.section('7. legacy data (no price_mode) — last group wins, unchanged');
r.test('Size M + Color Red = 150 (Color is last)', () => expectPrice(F.legacyTwoGroups, { Size: 'M', Color: 'Red' }, 150));
r.test('Size L + Color Blue = 160', () => expectPrice(F.legacyTwoGroups, { Size: 'L', Color: 'Blue' }, 160));
r.test('only Size chosen = that size price', () => expectPrice(F.legacyTwoGroups, { Size: 'L' }, 130));

r.section('8. legacy delta');
r.test('Large = root 100 + delta 50 = 150; Small = 100', () => {
  expectPrice(F.legacyDelta, { Size: 'Large' }, 150);
  expectPrice(F.legacyDelta, { Size: 'Small' }, 100);
});

r.section('edge cases');
r.test('no variants → product.price', () => expectPrice(F.noVariant, {}, 80));
r.test('nothing selected → product.price + 0', () => expectPrice(F.addOnly, {}, 500));
r.test('unknown option / group is ignored (server rejects it separately)', () => {
  expectPrice(F.shoeSetAdd, { Size: 'XL', Color: 'Brown' }, 120);
  expectPrice(F.shoeSetAdd, { Size: 'M', Shape: 'Round' }, 150);
});
r.test('null / undefined selection behaves like {}', () => {
  assert.strictEqual(be.computeVariantUnitPrice_(F.addOnly, null), 500);
  pages.forEach(({ name, ctx }) => assert.strictEqual(ctx.computeVariantUnitPrice(F.addOnly, undefined), 500, name));
});

r.section('9. derived product price (cheapest combination)');
r.test('set + add: cheapest is S/Black = 100', () => {
  assert.strictEqual(be.deriveVariantProductPrice_(F.shoeSetAdd.variants, 0, F.shoeSetAdd.variant_skus), 100);
});
r.test('add only: base 500 + cheapest add-ons (0 + 0) = 500', () => {
  assert.strictEqual(be.deriveVariantProductPrice_(F.addOnly.variants, 500, null), 500);
});
r.test('add only where every option costs extra: 500 + 10 = 510', () => {
  const groups = [{ name: 'Color', price_mode: 'add', options: [{ label: 'Red', price: 10 }, { label: 'Blue', price: 30 }] }];
  assert.strictEqual(be.deriveVariantProductPrice_(groups, 500, null), 510);
});
r.test('a cheaper SKU override wins (90)', () => {
  assert.strictEqual(be.deriveVariantProductPrice_(F.shoeSkuOverride.variants, 0, F.shoeSkuOverride.variant_skus), 90);
});
r.test('legacy: cheapest of the last group (120 → Red 150)', () => {
  assert.strictEqual(be.deriveVariantProductPrice_(F.legacyTwoGroups.variants, 120), 150);
});
r.test('brand/size/color: 1000', () => {
  assert.strictEqual(be.deriveVariantProductPrice_(F.brandSizeColor.variants, 0, null), 1000);
});
r.test('returns null for no groups, an empty group, or a non-positive combination', () => {
  assert.strictEqual(be.deriveVariantProductPrice_([], 100), null);
  assert.strictEqual(be.deriveVariantProductPrice_([{ name: 'A', options: [] }], 100), null);
  const zero = [{ name: 'A', price_mode: 'add', options: [{ label: 'x', price: 0 }] }];
  assert.strictEqual(be.deriveVariantProductPrice_(zero, 0, null), null);
});
r.test('frontend deriveVariantMinPrice agrees on every fixture', () => {
  [F.shoeSetAdd, F.addOnly, F.brandSizeColor, F.shoeSkuOverride, F.legacyTwoGroups, F.legacyDelta, F.thaiSetAdd].forEach((p) => {
    const expected = be.deriveVariantProductPrice_(p.variants, p.price, p.variant_skus);
    pages.forEach(({ name, ctx }) => assert.strictEqual(ctx.deriveVariantMinPrice(p), expected, name + ' ' + p.id));
  });
});

r.section('10. promotion snapshot combos use the same resolver');
r.test('enumerateVariantCombos_ basePrice equals computeVariantUnitPrice_ for every combination', () => {
  [F.shoeSetAdd, F.addOnly, F.brandSizeColor, F.shoeSkuOverride, F.legacyTwoGroups, F.legacyDelta].forEach((p) => {
    const combos = be.enumerateVariantCombos_(p);
    assert.strictEqual(combos.length, be.countVariantCombos_(p.variants), p.id + ' combo count');
    combos.forEach((c) => {
      assert.strictEqual(c.basePrice, be.computeVariantUnitPrice_(p, c.sel), p.id + ' ' + JSON.stringify(c.sel));
    });
  });
});
r.test('brand/size/color enumerates 2 × 3 × 2 = 12 combinations', () => {
  const combos = be.enumerateVariantCombos_(F.brandSizeColor);
  assert.strictEqual(combos.length, 12);
  const prices = combos.map((c) => c.basePrice).sort((a, b) => a - b);
  eq(prices, [1000, 1020, 1050, 1070, 1100, 1120, 2000, 2020, 2050, 2070, 2100, 2120]);
});
r.test('enumerateVariantKeys_ keys match the SKU map keys', () => {
  eq(be.enumerateVariantKeys_(F.shoeSetAdd).slice().sort(), Object.keys(F.shoeSetAdd.variant_skus).sort());
  eq(be.enumerateVariantKeys_(F.noVariant), ['']);
});
r.test('frontend enumerateVariantSelections matches backend order', () => {
  const expected = be.enumerateVariantSelections_(F.brandSizeColor.variants);
  pages.forEach(({ name, ctx }) => eq(ctx.enumerateVariantSelections(F.brandSizeColor.variants), expected, name));
});
r.test('frontend _buildVariantKey equals buildVariantKey_', () => {
  const sels = [{ Size: 'M', Color: 'Brown' }, { 'ไซส์': 'S', 'สี': 'น้ำตาล' }, {}];
  sels.forEach((sel) => {
    pages.forEach(({ name, ctx }) => assert.strictEqual(ctx._buildVariantKey(sel), be.buildVariantKey_(sel), name));
  });
});

r.done();
