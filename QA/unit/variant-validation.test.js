'use strict';
// Admin-side variant validation in code.gs: price_mode rules, the single "set"
// group limit, combination cap, base-price requirement, SKU map sanitising,
// legacy → SKU conversion and the snapshot fields derived from SKUs.
//
// Run: node variant-validation.test.js   (or `npm test`)

const assert = require('assert');
const F = require('./variant-fixtures');
const { createRunner, eq, plain } = require('./lib/runner');
const { loadVariantBackend } = require('./lib/loadBackend');

const be = loadVariantBackend();
const r = createRunner('variant validation — code.gs');

function group(name, mode, options) {
  const g = { name, type: 'text', options };
  if (mode !== undefined) g.price_mode = mode;
  return g;
}
function opts(pairs) { return pairs.map(([label, price]) => ({ label, price })); }
function rejects(result, pattern, message) {
  assert.strictEqual(result.ok, false, message || 'expected rejection');
  if (pattern) assert.match(String(result.error), pattern, message);
}

r.section('11. at most one "set" group');
r.test('two explicit "set" groups are rejected with TOO_MANY_SET_GROUPS', () => {
  const res = be.sanitizeVariantGroups_([
    group('Size', 'set', opts([['S', 100], ['M', 150]])),
    group('Brand', 'set', opts([['A', 1000], ['B', 2000]]))
  ]);
  rejects(res, /ตั้งราคา/);
  assert.strictEqual(res.code, 'TOO_MANY_SET_GROUPS');
  assert.match(res.error, /Size/);
  assert.match(res.error, /Brand/);
});
r.test('one "set" + any number of "add" groups is accepted and keeps price_mode', () => {
  const res = be.sanitizeVariantGroups_([
    group('Brand', 'set', opts([['A', 1000], ['B', 2000]])),
    group('Size', 'add', opts([['S', 0], ['M', 50]])),
    group('Color', 'add', opts([['Black', 0], ['Brown', 20]]))
  ]);
  assert.strictEqual(res.ok, true, res.error);
  eq(res.value.map((g) => g.price_mode), ['set', 'add', 'add']);
});
r.test('zero "set" groups (all "add") is accepted', () => {
  const res = be.sanitizeVariantGroups_([group('Color', 'add', opts([['Black', 0], ['Brown', 20]]))]);
  assert.strictEqual(res.ok, true, res.error);
});
r.test('legacy payload without any price_mode keeps last-wins and stores no price_mode', () => {
  const res = be.sanitizeVariantGroups_(F.clone(F.legacyTwoGroups.variants));
  assert.strictEqual(res.ok, true, res.error);
  res.value.forEach((g) => assert.strictEqual(g.price_mode, undefined));
});
r.test('once one group declares a mode, a group without one counts as "set"', () => {
  const res = be.sanitizeVariantGroups_([
    group('Size', undefined, opts([['S', 100]])),
    group('Brand', 'set', opts([['A', 1000]]))
  ]);
  rejects(res, /ตั้งราคา/);
  const ok = be.sanitizeVariantGroups_([
    group('Size', undefined, opts([['S', 100]])),
    group('Color', 'add', opts([['Black', 0]]))
  ]);
  assert.strictEqual(ok.ok, true, ok.error);
  eq(ok.value.map((g) => g.price_mode), ['set', 'add']);
});

r.section('12. option price rules per mode');
r.test('"set" price 0 is rejected', () => {
  rejects(be.sanitizeVariantGroups_([group('Size', 'set', opts([['S', 0]]))]), /มากกว่า 0/);
});
r.test('"add" price 0 is accepted', () => {
  const res = be.sanitizeVariantGroups_([group('Color', 'add', opts([['Black', 0]]))]);
  assert.strictEqual(res.ok, true, res.error);
  assert.strictEqual(res.value[0].options[0].price, 0);
});
r.test('"add" negative price is rejected', () => {
  rejects(be.sanitizeVariantGroups_([group('Color', 'add', opts([['Black', -5]]))]), /0 บาทขึ้นไป/);
});
r.test('NaN / text / Infinity / empty prices are rejected in both modes', () => {
  ['set', 'add'].forEach((mode) => {
    [NaN, 'abc', Infinity, -Infinity].forEach((bad) => {
      rejects(be.sanitizeVariantGroups_([group('G', mode, [{ label: 'x', price: bad }])]), null, mode + ' ' + bad);
    });
    ['', null, undefined, '   '].forEach((empty) => {
      rejects(be.sanitizeVariantGroups_([group('G', mode, [{ label: 'x', price: empty }])]), /กรุณาใส่ราคา/, mode + ' ' + empty);
    });
  });
});
r.test('numeric strings are coerced ("20" → 20)', () => {
  const res = be.sanitizeVariantGroups_([group('Color', 'add', [{ label: 'Brown', price: '20' }])]);
  assert.strictEqual(res.ok, true, res.error);
  assert.strictEqual(res.value[0].options[0].price, 20);
});
r.test('negative option weight is rejected; empty weight becomes 0', () => {
  rejects(be.sanitizeVariantGroups_([group('Size', 'set', [{ label: 'S', price: 1, weight_grams: -1 }])]), /น้ำหนัก/);
  const res = be.sanitizeVariantGroups_([group('Size', 'set', [{ label: 'S', price: 1, weight_grams: '' }])]);
  assert.strictEqual(res.value[0].options[0].weight_grams, 0);
});
r.test('existing rules still hold: duplicate labels / group names, empty groups', () => {
  rejects(be.sanitizeVariantGroups_([group('Size', 'set', opts([['S', 1], [' s ', 2]]))]), /ซ้ำกัน/);
  rejects(be.sanitizeVariantGroups_([
    group('Size', 'set', opts([['S', 1]])), group(' size ', 'add', opts([['x', 0]]))
  ]), /ซ้ำกัน/);
  rejects(be.sanitizeVariantGroups_([group('Size', 'set', [])]), /อย่างน้อย 1/);
  rejects(be.sanitizeVariantGroups_('nope'), /array/);
});
r.test('legacy option stock is validated and kept for conversion; new payloads carry none', () => {
  rejects(be.sanitizeVariantGroups_([group('Size', 'set', [{ label: 'S', price: 1, stock: -2 }])]), /สต็อก/);
  rejects(be.sanitizeVariantGroups_([group('Size', 'set', [{ label: 'S', price: 1, stock: 1.5 }])]), /สต็อก/);
  const kept = be.sanitizeVariantGroups_([group('Size', 'set', [{ label: 'S', price: 1, stock: '' }])]);
  assert.strictEqual(kept.value[0].options[0].stock, -1);
  const none = be.sanitizeVariantGroups_([group('Size', 'set', [{ label: 'S', price: 1 }])]);
  assert.strictEqual('stock' in none.value[0].options[0], false);
});

r.section('13. price_mode values');
r.test('unknown price_mode is rejected', () => {
  rejects(be.sanitizeVariantGroups_([group('Size', 'multiply', opts([['S', 1]]))]), /price_mode/);
});
r.test('variantGroupPriceMode_: missing / unknown → "set", "add" → "add"', () => {
  assert.strictEqual(be.variantGroupPriceMode_({}), 'set');
  assert.strictEqual(be.variantGroupPriceMode_(null), 'set');
  assert.strictEqual(be.variantGroupPriceMode_({ price_mode: 'weird' }), 'set');
  assert.strictEqual(be.variantGroupPriceMode_({ price_mode: 'add' }), 'add');
});

r.section('14. base price required when no group sets the price');
r.test('add-only groups need product.price > 0', () => {
  const groups = F.addOnly.variants;
  [0, '', undefined, null, NaN, -1, 'abc'].forEach((bad) => {
    rejects(be.validateVariantBasePrice_(groups, bad), /ราคาหลัก/, String(bad));
  });
  assert.strictEqual(be.validateVariantBasePrice_(groups, 500).ok, true);
  assert.strictEqual(be.validateVariantBasePrice_(groups, '500').ok, true);
});
r.test('not required with a "set" group, legacy groups, or no groups', () => {
  assert.strictEqual(be.validateVariantBasePrice_(F.shoeSetAdd.variants, 0).ok, true);
  assert.strictEqual(be.validateVariantBasePrice_(F.legacyTwoGroups.variants, 0).ok, true);
  assert.strictEqual(be.validateVariantBasePrice_([], 0).ok, true);
});

r.section('15. combination cap');
function sized(n, prefix) {
  return Array.from({ length: n }, (_, i) => ({ label: prefix + i, price: 0 }));
}
r.test('MAX_VARIANT_COMBOS is 300', () => assert.strictEqual(be.MAX_VARIANT_COMBOS, 300));
r.test('10 × 30 = 300 combinations is accepted', () => {
  const res = be.sanitizeVariantGroups_([
    group('A', 'set', sized(10, 'a').map((o) => Object.assign(o, { price: 10 }))),
    group('B', 'add', sized(30, 'b'))
  ]);
  assert.strictEqual(res.ok, true, res.error);
});
r.test('7 × 7 × 7 = 343 combinations is rejected with TOO_MANY_VARIANT_COMBOS', () => {
  const res = be.sanitizeVariantGroups_([
    group('A', 'set', sized(7, 'a').map((o) => Object.assign(o, { price: 10 }))),
    group('B', 'add', sized(7, 'b')),
    group('C', 'add', sized(7, 'c'))
  ]);
  rejects(res, /343/);
  assert.strictEqual(res.code, 'TOO_MANY_VARIANT_COMBOS');
});

r.section('16. sanitizeVariantSkus_');
const shoeGroups = F.shoeSetAdd.variants;
r.test('valid full map passes through unchanged', () => {
  const res = be.sanitizeVariantSkus_(F.clone(F.shoeSetAdd.variant_skus), shoeGroups);
  assert.strictEqual(res.ok, true, res.error);
  eq(res.value, F.shoeSetAdd.variant_skus);
});
r.test('unknown keys are dropped, missing combinations get stock 0', () => {
  const res = be.sanitizeVariantSkus_({
    'Color=Black|Size=S': { stock: 3 },
    'Color=Purple|Size=S': { stock: 9 },
    'Size=S': { stock: 9 }
  }, shoeGroups);
  assert.strictEqual(res.ok, true, res.error);
  eq(Object.keys(res.value).sort(), Object.keys(F.shoeSetAdd.variant_skus).sort());
  assert.strictEqual(res.value['Color=Black|Size=S'].stock, 3);
  assert.strictEqual(res.value['Color=Brown|Size=L'].stock, 0);
});
r.test('null / undefined map → every combination at stock 0', () => {
  const res = be.sanitizeVariantSkus_(undefined, shoeGroups);
  assert.strictEqual(Object.keys(res.value).length, 6);
  Object.values(res.value).forEach((e) => eq(e, { stock: 0 }));
});
r.test('stock: -1 and "" mean unlimited; -2, 1.5, "x" rejected', () => {
  const ok = be.sanitizeVariantSkus_({ 'Color=Black|Size=S': { stock: -1 }, 'Color=Brown|Size=S': { stock: '' } }, shoeGroups);
  assert.strictEqual(ok.value['Color=Black|Size=S'].stock, -1);
  assert.strictEqual(ok.value['Color=Brown|Size=S'].stock, -1);
  [-2, 1.5, 'x'].forEach((bad) => {
    rejects(be.sanitizeVariantSkus_({ 'Color=Black|Size=S': { stock: bad } }, shoeGroups), /สต็อก/, String(bad));
  });
});
r.test('price override must be > 0; empty override is omitted', () => {
  [0, -10, 'abc'].forEach((bad) => {
    rejects(be.sanitizeVariantSkus_({ 'Color=Black|Size=S': { stock: 1, price: bad } }, shoeGroups), /ราคาพิเศษ/, String(bad));
  });
  const ok = be.sanitizeVariantSkus_({ 'Color=Black|Size=S': { stock: 1, price: '' }, 'Color=Brown|Size=S': { stock: 1, price: '90' } }, shoeGroups);
  assert.strictEqual('price' in ok.value['Color=Black|Size=S'], false);
  assert.strictEqual(ok.value['Color=Brown|Size=S'].price, 90);
});
r.test('weight must be ≥ 0; 0 / empty is omitted', () => {
  rejects(be.sanitizeVariantSkus_({ 'Color=Black|Size=S': { stock: 1, weight_grams: -1 } }, shoeGroups), /น้ำหนัก/);
  const ok = be.sanitizeVariantSkus_({ 'Color=Black|Size=S': { stock: 1, weight_grams: 0 }, 'Color=Brown|Size=S': { stock: 1, weight_grams: '450' } }, shoeGroups);
  assert.strictEqual('weight_grams' in ok.value['Color=Black|Size=S'], false);
  assert.strictEqual(ok.value['Color=Brown|Size=S'].weight_grams, 450);
});
r.test('non-object map or entry is rejected; unknown entry fields are stripped', () => {
  rejects(be.sanitizeVariantSkus_([], shoeGroups), /object/);
  rejects(be.sanitizeVariantSkus_('x', shoeGroups), /object/);
  rejects(be.sanitizeVariantSkus_({ 'Color=Black|Size=S': 5 }, shoeGroups), /ไม่ถูกต้อง/);
  const ok = be.sanitizeVariantSkus_({ 'Color=Black|Size=S': { stock: 1, hacker: true } }, shoeGroups);
  eq(ok.value['Color=Black|Size=S'], { stock: 1 });
});

r.section('17. legacy → SKU conversion');
r.test('single group: each SKU copies its option stock/weight, no review needed', () => {
  const res = be.deriveLegacyVariantSkus_(F.legacySingleGroup);
  eq(res.skus, {
    'Size=S': { stock: 50, weight_grams: 300 },
    'Size=M': { stock: 0, weight_grams: 40 },
    'Size=L': { stock: -1, weight_grams: 40 }
  });
  assert.strictEqual(res.needs_review, false);
});
r.test('two groups: last group stock copied into every combination, needs review', () => {
  const res = be.deriveLegacyVariantSkus_(F.legacyTwoGroups);
  assert.strictEqual(res.needs_review, true);
  assert.strictEqual(res.skus['Color=Red|Size=M'].stock, 10);
  assert.strictEqual(res.skus['Color=Red|Size=L'].stock, 10);
  assert.strictEqual(res.skus['Color=Blue|Size=M'].stock, 0);
  // Blue has weight 0 → falls back to Size weight (last option with weight > 0)
  assert.strictEqual(res.skus['Color=Blue|Size=L'].weight_grams, 110);
});
r.test('does not mutate the product', () => {
  const p = F.clone(F.legacyTwoGroups);
  const before = JSON.stringify(p);
  be.deriveLegacyVariantSkus_(p);
  assert.strictEqual(JSON.stringify(p), before);
});
r.test('buildVariantSkusForSave_: explicit map is validated', () => {
  const res = be.buildVariantSkusForSave_(shoeGroups, { 'Color=Black|Size=S': { stock: 7 } }, null);
  assert.strictEqual(res.value['Color=Black|Size=S'].stock, 7);
  assert.strictEqual(res.value['Color=Black|Size=M'].stock, 0);
});
r.test('buildVariantSkusForSave_: legacy client option stock is converted', () => {
  const groups = F.clone(F.legacySingleGroup.variants);
  const res = be.buildVariantSkusForSave_(groups, undefined, { 'Size=S': { stock: 999 } });
  eq(plain(res.value), { 'Size=S': { stock: 50 }, 'Size=M': { stock: 0 }, 'Size=L': { stock: -1 } });
});
r.test('buildVariantSkusForSave_: no stock anywhere carries existing SKUs over (new combos 0)', () => {
  const groups = be.stripVariantOptionStock_(F.shoeSetAdd.variants).concat([]);
  groups[1] = Object.assign({}, groups[1], { options: groups[1].options.concat([{ label: 'White', price: 10 }]) });
  const res = be.buildVariantSkusForSave_(groups, undefined, F.shoeSetAdd.variant_skus);
  assert.strictEqual(res.value['Color=Black|Size=S'].stock, 3);
  assert.strictEqual(res.value['Color=Black|Size=M'].weight_grams, 700);
  assert.strictEqual(res.value['Color=White|Size=S'].stock, 0);
});
r.test('buildVariantSkusForSave_: nothing known → unlimited (old option default)', () => {
  const res = be.buildVariantSkusForSave_(be.stripVariantOptionStock_(F.shoeSetAdd.variants), undefined, null);
  Object.values(res.value).forEach((e) => assert.strictEqual(e.stock, -1));
});
r.test('stripVariantOptionStock_ removes stock without mutating input', () => {
  const src = F.clone(F.legacyTwoGroups.variants);
  const out = be.stripVariantOptionStock_(src);
  out.forEach((g) => g.options.forEach((o) => assert.strictEqual('stock' in o, false)));
  assert.strictEqual(src[0].options[0].stock, 20);
});

r.section('snapshot fields');
r.test('SKU product: min_price, source "sku", option stock = per-option total', () => {
  const p = be.attachVariantSkuSnapshot_(F.clone(F.shoeSetAdd));
  assert.strictEqual(p.variant_skus_source, 'sku');
  assert.strictEqual(p.min_price, 100);
  const size = p.variants[0].options;
  eq(size.map((o) => o.stock), [3, 7, -1]); // S: 3+0, M: 2+5, L: unlimited
  const color = p.variants[1].options;
  eq(color.map((o) => o.stock), [-1, 6]);    // Black: L unlimited, Brown: 0+5+1
});
r.test('add-only product keeps base price and gets min_price from add-ons', () => {
  const p = F.clone(F.addOnly);
  p.variants[0].options[0].price = 5; // Black +5, Brown +20
  be.attachVariantSkuSnapshot_(p);
  assert.strictEqual(p.price, 500);
  assert.strictEqual(p.min_price, 505);
});
r.test('legacy product: source "legacy", no SKU map, option stock untouched', () => {
  const p = be.attachVariantSkuSnapshot_(F.clone(F.legacyTwoGroups));
  assert.strictEqual(p.variant_skus_source, 'legacy');
  assert.strictEqual(p.variant_skus, null);
  assert.strictEqual(p.variants[0].options[1].stock, 7);
  assert.strictEqual(p.min_price, 150);
});
r.test('no-variant product: min_price = price', () => {
  const p = be.attachVariantSkuSnapshot_(F.clone(F.noVariant));
  assert.strictEqual(p.min_price, 80);
  assert.strictEqual(p.variant_skus_source, '');
});
r.test('_productSortPrice_ prefers min_price', () => {
  assert.strictEqual(be._productSortPrice_({ price: 500, min_price: 505 }), 505);
  assert.strictEqual(be._productSortPrice_({ price: 80 }), 80);
});
r.test('_parseVariantSkusCell_: empty / invalid / {} / array → null', () => {
  ['', null, undefined, 'not json', '{}', '[]', '5'].forEach((cell) => {
    assert.strictEqual(be._parseVariantSkusCell_(cell), null, String(cell));
  });
  eq(be._parseVariantSkusCell_('{"Size=S":{"stock":1}}'), { 'Size=S': { stock: 1 } });
});

r.section('stock editor helpers');
r.test('buildStockSummarySkus_ lists every combination with a readable label', () => {
  const rows = be.buildStockSummarySkus_(F.shoeSetAdd);
  assert.strictEqual(rows.length, 6);
  eq(rows[0], { key: 'Color=Black|Size=S', label: 'S / Black', stock: 3, needs_review: false });
});
r.test('buildStockSummarySkus_ derives legacy rows and flags review', () => {
  const rows = be.buildStockSummarySkus_(F.legacyTwoGroups);
  assert.strictEqual(rows.length, 4);
  rows.forEach((row) => assert.strictEqual(row.needs_review, true));
});
r.test('applySkuStockUpdates_ changes only the given keys and keeps price/weight', () => {
  const out = be.applySkuStockUpdates_(F.clone(F.shoeSkuOverride), {
    'Color=Black|Size=S': '12', 'Color=Brown|Size=M': '', 'Nope=1': 4
  });
  eq(out['Color=Black|Size=S'], { stock: 12, price: 90 });
  eq(out['Color=Brown|Size=M'], { stock: -1 });
  eq(out['Color=Black|Size=M'], { stock: 2, weight_grams: 700 });
  assert.strictEqual('Nope=1' in out, false);
});
r.test('applySkuStockUpdates_ migrates a legacy product to a full SKU map', () => {
  const out = be.applySkuStockUpdates_(F.clone(F.legacyTwoGroups), { 'Color=Red|Size=M': 4 });
  assert.strictEqual(Object.keys(out).length, 4);
  assert.strictEqual(out['Color=Red|Size=M'].stock, 4);
  assert.strictEqual(out['Color=Red|Size=L'].stock, 10);
});

r.done();
