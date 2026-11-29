'use strict';

const assert = require('assert');
const { loadVariantBackend } = require('./lib/loadBackend');
const F = require('./variant-fixtures');

// resolveServerVariantSelection_ prices/weighs through the shared variant core
// (computeVariantUnitPrice_ / resolveVariantSku_), so load it alongside.
const context = loadVariantBackend([
  'parseBoundedPositiveInteger_',
  'resolveServerVariantSelection_',
  'normalizeOrderCart_'
], {
  MAX_ORDER_LINES: 100,
  MAX_QTY_PER_LINE: 9999,
  MAX_QTY_PER_PRODUCT_VARIANT: 9999,
  MAX_QTY_PER_PRODUCT: 9999,
  MAX_TOTAL_ORDER_QTY: 50000,
  MAX_SAFE_INTEGER_TEXT_: '9007199254740991'
});

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('  ok - ' + name);
}
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}
function item(productId, qty, selectedVariants) {
  return { product_id: productId, qty, selected_variants: selectedVariants };
}

const noVariant = {
  id: 'product-basic', title: 'Generic Basic', price: 100, weight_grams: 50,
  image_drive_file_id: 'root-image', image_url: 'root-url', variants: []
};
const twoGroups = {
  id: 'product-two-groups', title: 'Generic Configurable', price: 100, weight_grams: 50,
  image_drive_file_id: 'root-image', image_url: 'root-url',
  variants: [
    { name: 'Size', options: [
      { label: 'M', price: 120, weight_grams: 100, stock: 20, image_file_id: 'size-image', image: 'size-url' },
      { label: 'L', price: 130, weight_grams: 110, stock: 20 }
    ] },
    { name: 'Color', options: [
      { label: 'Red', price: 150, weight_grams: 200, stock: 10 },
      { label: 'Blue', price: 160, weight_grams: 210, stock: 10 }
    ] }
  ]
};
const productMap = {
  [noVariant.id]: noVariant,
  [twoGroups.id]: twoGroups
};

console.log('backend zero-trust cart validation');

test('rejects a missing single variant group', () => {
  const oneGroup = Object.assign({}, twoGroups, { id: 'one-group', variants: [twoGroups.variants[0]] });
  const result = context.normalizeOrderCart_([item(oneGroup.id, 1, {})], { [oneGroup.id]: oneGroup });
  assert.strictEqual(result.error, 'VARIANT_SELECTION_REQUIRED');
  assert.strictEqual(result.variant_group, 'Size');
});

test('rejects an incomplete multi-group selection', () => {
  const result = context.normalizeOrderCart_([item(twoGroups.id, 1, { Size: 'M' })], productMap);
  assert.strictEqual(result.error, 'VARIANT_SELECTION_REQUIRED');
  assert.strictEqual(result.variant_group, 'Color');
});

test('rejects unknown groups, unknown options, and non-object selections', () => {
  assert.strictEqual(context.normalizeOrderCart_([
    item(twoGroups.id, 1, { Size: 'M', Color: 'Red', Material: 'Cotton' })
  ], productMap).error, 'INVALID_VARIANT_GROUP');
  assert.strictEqual(context.normalizeOrderCart_([
    item(twoGroups.id, 1, { Size: 'M', Color: 'Green' })
  ], productMap).error, 'INVALID_VARIANT_OPTION');
  assert.strictEqual(context.normalizeOrderCart_([
    item(twoGroups.id, 1, [])
  ], productMap).error, 'INVALID_VARIANT_OPTION');
});

test('derives canonical variant pricing, weight, image, key, and display text on the server', () => {
  const result = context.normalizeOrderCart_([
    item(twoGroups.id, 2, { Color: 'Red', Size: 'M' })
  ], productMap);
  assert.strictEqual(result.ok, true);
  const line = result.items[0];
  assert.strictEqual(line.rawUnitPrice, 150);
  assert.strictEqual(line.itemWeight, 200);
  assert.strictEqual(line.itemImgFileId, 'size-image');
  assert.strictEqual(line.variantKey, 'Color=Red|Size=M');
  assert.strictEqual(line.variant_info, 'Size: M, Color: Red');
  assert.deepStrictEqual(plain(line.selectedVariants), { Size: 'M', Color: 'Red' });
});

test('keeps no-variant products backward compatible and rejects invented groups', () => {
  assert.strictEqual(context.normalizeOrderCart_([item(noVariant.id, 1, {})], productMap).ok, true);
  assert.strictEqual(context.normalizeOrderCart_([item(noVariant.id, 1)], productMap).ok, true);
  assert.strictEqual(context.normalizeOrderCart_([
    item(noVariant.id, 1, { Size: 'M' })
  ], productMap).error, 'INVALID_VARIANT_GROUP');
});

test('accepts only canonical positive safe integers', () => {
  const invalid = [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1,
    '0', '-1', '1.5', 'NaN', 'Infinity', '1e3', '+1', '01', '9'.repeat(1000), '9007199254740992'];
  invalid.forEach((qty) => assert.strictEqual(
    context.parseBoundedPositiveInteger_(qty, 9999).error,
    'INVALID_QTY',
    'expected INVALID_QTY for ' + String(qty).slice(0, 30)
  ));
  assert.deepStrictEqual(plain(context.parseBoundedPositiveInteger_(' 12 ', 9999)), { ok: true, value: 12 });
});

test('enforces the per-line quantity boundary', () => {
  assert.strictEqual(context.normalizeOrderCart_([item(noVariant.id, 9999, {})], productMap).ok, true);
  assert.strictEqual(context.normalizeOrderCart_([item(noVariant.id, '9999', {})], productMap).ok, true);
  const over = context.normalizeOrderCart_([item(noVariant.id, 10000, {})], productMap);
  assert.strictEqual(over.error, 'QTY_LIMIT_EXCEEDED');
  assert.strictEqual(over.limit, 9999);
});

test('enforces the raw line-count boundary before aggregation', () => {
  const hundred = Array.from({ length: 100 }, () => item(noVariant.id, 1, {}));
  assert.strictEqual(context.normalizeOrderCart_(hundred, productMap).ok, true);
  assert.strictEqual(context.normalizeOrderCart_(hundred.concat(item(noVariant.id, 1, {})), productMap).error, 'TOO_MANY_ITEMS');
});

test('duplicate product+variant lines cannot evade the aggregate limit', () => {
  const result = context.normalizeOrderCart_([
    item(twoGroups.id, 5000, { Size: 'M', Color: 'Red' }),
    item(twoGroups.id, 5000, { Color: 'Red', Size: 'M' })
  ], productMap);
  assert.strictEqual(result.error, 'QTY_LIMIT_EXCEEDED');
  assert.strictEqual(result.scope, 'product_variant');
});

test('different variants of one product cannot evade the product limit', () => {
  const result = context.normalizeOrderCart_([
    item(twoGroups.id, 6000, { Size: 'M', Color: 'Red' }),
    item(twoGroups.id, 4000, { Size: 'L', Color: 'Blue' })
  ], productMap);
  assert.strictEqual(result.error, 'QTY_LIMIT_EXCEEDED');
  assert.strictEqual(result.scope, 'product');
});

test('enforces the whole-order total at 50,000 units', () => {
  const map = {};
  const exact = [];
  for (let i = 0; i < 6; i++) {
    const product = Object.assign({}, noVariant, { id: 'total-product-' + i });
    map[product.id] = product;
    exact.push(item(product.id, i < 5 ? 9999 : 5, {}));
  }
  assert.strictEqual(context.normalizeOrderCart_(exact, map).ok, true);
  exact[5].qty = 6;
  const over = context.normalizeOrderCart_(exact, map);
  assert.strictEqual(over.error, 'QTY_LIMIT_EXCEEDED');
  assert.strictEqual(over.scope, 'order');
});

test('fails closed for malformed items and missing products', () => {
  assert.strictEqual(context.normalizeOrderCart_({}, productMap).error, 'INVALID_ITEMS');
  assert.strictEqual(context.normalizeOrderCart_([null], productMap).error, 'INVALID_ITEMS');
  assert.strictEqual(context.normalizeOrderCart_([item('missing-product', 1, {})], productMap).error, 'PRODUCT_NOT_FOUND');
});

test('prices "set" + "add" groups on the server (M + Brown = 170)', () => {
  const map = { [F.shoeSetAdd.id]: F.shoeSetAdd };
  const result = context.normalizeOrderCart_([item(F.shoeSetAdd.id, 1, { Size: 'M', Color: 'Brown' })], map);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.items[0].rawUnitPrice, 170);
  assert.strictEqual(result.items[0].variantKey, 'Color=Brown|Size=M');
});

test('add-only product prices from the product base (500 + 20 + 15)', () => {
  const map = { [F.addOnly.id]: F.addOnly };
  const result = context.normalizeOrderCart_([item(F.addOnly.id, 1, { Color: 'Brown', Wrap: 'Yes' })], map);
  assert.strictEqual(result.items[0].rawUnitPrice, 535);
  assert.strictEqual(result.items[0].itemWeight, 250);
});

test('brand (set) + size + color (add) = 2120 on the server', () => {
  const map = { [F.brandSizeColor.id]: F.brandSizeColor };
  const result = context.normalizeOrderCart_([
    item(F.brandSizeColor.id, 1, { Brand: 'B', Size: 'L', Color: 'Brown' })
  ], map);
  assert.strictEqual(result.items[0].rawUnitPrice, 2120);
});

test('SKU price override and SKU weight reach the order line', () => {
  const map = { [F.shoeSkuOverride.id]: F.shoeSkuOverride };
  const result = context.normalizeOrderCart_([
    item(F.shoeSkuOverride.id, 1, { Size: 'S', Color: 'Black' }),
    item(F.shoeSkuOverride.id, 1, { Size: 'M', Color: 'Black' })
  ], map);
  assert.strictEqual(result.items[0].rawUnitPrice, 90);
  assert.strictEqual(result.items[1].rawUnitPrice, 150);
  assert.strictEqual(result.items[1].itemWeight, 700);
});

test('client-sent price / weight / SKU fields are ignored', () => {
  const map = { [F.shoeSetAdd.id]: F.shoeSetAdd };
  const forged = Object.assign(item(F.shoeSetAdd.id, 1, { Size: 'M', Color: 'Brown' }), {
    price: 1, unit_price: 1, unitPrice: 1, weight_grams: 1, variant_skus: { 'Color=Brown|Size=M': { price: 1 } }
  });
  const result = context.normalizeOrderCart_([forged], map);
  assert.strictEqual(result.items[0].rawUnitPrice, 170);
  assert.strictEqual(result.items[0].itemWeight, 550);
});

test('an "add" option at +0 is a valid selection', () => {
  const map = { [F.shoeSetAdd.id]: F.shoeSetAdd };
  const result = context.normalizeOrderCart_([item(F.shoeSetAdd.id, 1, { Size: 'S', Color: 'Black' })], map);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.items[0].rawUnitPrice, 100);
});

test('stale-cart variant errors identify the exact line (title + selection)', () => {
  const map = { [F.shoeSetAdd.id]: F.shoeSetAdd };
  const removed = context.normalizeOrderCart_([item(F.shoeSetAdd.id, 1, { Size: 'XL', Color: 'Brown' })], map);
  assert.strictEqual(removed.error, 'INVALID_VARIANT_OPTION');
  assert.strictEqual(removed.product_id, F.shoeSetAdd.id);
  assert.strictEqual(removed.title, 'Shoe');
  assert.deepStrictEqual(plain(removed.selected_variants), { Size: 'XL', Color: 'Brown' });
  const added = context.normalizeOrderCart_([item(F.shoeSetAdd.id, 1, { Size: 'M' })], map);
  assert.strictEqual(added.error, 'VARIANT_SELECTION_REQUIRED');
  assert.strictEqual(added.variant_group, 'Color');
  assert.deepStrictEqual(plain(added.selected_variants), { Size: 'M' });
  const malformed = context.normalizeOrderCart_([item(F.shoeSetAdd.id, 1, [])], map);
  assert.deepStrictEqual(plain(malformed.selected_variants), {});
});

console.log('\n' + passed + ' tests passed');
