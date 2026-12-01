'use strict';
// Promotion / gift-rule target + condition behaviour (backend, code.gs).
//
// Sections 1–4 are CHARACTERIZATION tests written before the "unified item list"
// refactor (target_type 'items', condition_type 'required_items'). They pin the
// behaviour of the LEGACY shapes (target_type product|variant, condition_type
// required_products|required_variants). The refactor must keep every expected
// value here unchanged — old rows in the sheet still use these shapes.
//
// If the refactor adds helper functions, append their names to BACKEND_FUNCTIONS;
// never edit an expected value in sections 1–4.
//
// Run: node promo-items.test.js   (or `npm test`)

const assert = require('assert');
const { createRunner } = require('./lib/runner');
const { loadVariantBackend } = require('./lib/loadBackend');

const BACKEND_FUNCTIONS = [
  'calcPromotionPrice_',
  '_getScheduleStatus_',
  'getPromotionStatus_',
  '_promoIsActive_',
  'promoMatchesTarget_',
  'resolveBestPromotionForLine_',
  'intervalsOverlap_',
  'targetsOverlap_',
  '_promoRequiredMet_',
  'evaluatePromotionQualified_',
  'evaluateMinSubtotalGiftRule_',
  'evaluateRequiredProductsGiftRule_',
  'evaluateRequiredVariantsGiftRule_',
  'evaluateGiftRule_',
  '_normalizeItemRef_',
  '_legacyTargetToItems_',
  '_legacyConditionToItems_',
  '_itemRefMatches_',
  '_itemRefRank_',
  '_itemRefQty_',
  '_itemRefsOverlap_',
  '_promoMatchRank_',
  '_itemRefsRequiredMet_',
  'evaluateRequiredItemsGiftRule_',
  '_variantKeyLabel_',
  '_validateItemRefs_',
  'validatePromotionPayload_',
  '_promotionStaleRefs_',
  '_giftIsPositiveInteger_',
  '_giftIsValidStock_',
  '_giftIsPositiveNumber_',
  '_giftItemContractErrors_',
  '_giftOperationalContext_',
  '_giftRuleContractErrors_',
  '_validateGiftRulePayload_',
  'formatGiftConditionSummary_',
  'formatGiftConditionDetails_',
  '_normalizeSchedule_',
  '_validateScheduleWindow_',
  'listPromotionsRpc',
  'getPromotionRpc',
  '_itemRefsNearMiss_',
  '_promoTargetDescriptor_',
  '_promoConditionDescriptor_',
  '_conditionTypeForPatch_'
];

const products = [
  { id: 'P1', title: 'เสื้อ', variants: [
    { name: 'Color', options: [{ label: 'Black' }, { label: 'Brown' }] },
    { name: 'Size', options: [{ label: 'S' }, { label: 'M' }] }
  ] },
  { id: 'P2', title: 'แก้ว', variants: [] }
];
let rpcPromos = [];
const be = loadVariantBackend(BACKEND_FUNCTIONS, {
  getSnap_: () => products,
  listGiftItemsFromSheet_: () => [{ gift_id: 'G1', stock: 10 }],
  requireAdmin_: () => ({ userId: 'admin' }),
  listPromotionsFromSheet_: () => rpcPromos
});
const r = createRunner('promotion / gift targets + conditions — backend');

const NOW = new Date('2026-06-15T12:00:00Z');
const VK_S_BLACK = 'Color=Black|Size=S';
const VK_S_BROWN = 'Color=Brown|Size=S';
const VK_M_BLACK = 'Color=Black|Size=M';

let seq = 0;
function promo(fields) {
  seq++;
  return Object.assign({
    promotion_id: 'p' + seq,
    name: 'promo ' + seq,
    enabled: true,
    starts_at: '2026-01-01T00:00:00Z',
    ends_at: '',
    no_end_date: true,
    deleted_at: '',
    created_at: '2026-01-0' + Math.min(9, seq) + 'T00:00:00Z',
    discount_type: 'fixed',
    discount_value: 10,
    application_mode: 'direct',
    discount_scope: 'item',
    target_type: 'all',
    target: []
  }, fields);
}
function winner(promos, pid, vk, base, filter) {
  const res = be.resolveBestPromotionForLine_(promos, pid, vk, base, NOW, filter);
  return res ? res.promo.promotion_id : null;
}
function ctx(items, subtotal) {
  return { items: items, subtotal_after_promo: subtotal || 0 };
}
function line(pid, vk, qty) { return { product_id: pid, variant_key: vk || '', qty: qty }; }

/* ---------------------------------------------------------------- 1 */
r.section('1. legacy target matching + winner (resolveBestPromotionForLine_)');

r.test('"all" matches any product and any variant', () => {
  const a = promo({ promotion_id: 'all' });
  assert.strictEqual(winner([a], 'P1', '', 100), 'all');
  assert.strictEqual(winner([a], 'P2', VK_S_BLACK, 100), 'all');
});
r.test('"product" matches every variant of that product only', () => {
  const p = promo({ promotion_id: 'prod', target_type: 'product', target: [{ product_id: 'P1' }] });
  assert.strictEqual(winner([p], 'P1', '', 100), 'prod');
  assert.strictEqual(winner([p], 'P1', VK_S_BLACK, 100), 'prod');
  assert.strictEqual(winner([p], 'P2', '', 100), null);
});
r.test('"variant" matches only the exact key (not the product root, not other keys)', () => {
  const v = promo({ promotion_id: 'var', target_type: 'variant', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }] });
  assert.strictEqual(winner([v], 'P1', VK_S_BLACK, 100), 'var');
  assert.strictEqual(winner([v], 'P1', VK_S_BROWN, 100), null);
  assert.strictEqual(winner([v], 'P1', '', 100), null);
  assert.strictEqual(winner([v], 'P2', VK_S_BLACK, 100), null);
});
r.test('best price wins over specificity', () => {
  const allBig = promo({ promotion_id: 'allBig', discount_value: 50 });
  const varSmall = promo({ promotion_id: 'varSmall', discount_value: 5, target_type: 'variant', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }] });
  assert.strictEqual(winner([varSmall, allBig], 'P1', VK_S_BLACK, 100), 'allBig');
});
r.test('equal price: variant > product > all (regardless of order)', () => {
  const a = promo({ promotion_id: 'a' });
  const p = promo({ promotion_id: 'p', target_type: 'product', target: [{ product_id: 'P1' }] });
  const v = promo({ promotion_id: 'v', target_type: 'variant', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }] });
  assert.strictEqual(winner([a, p, v], 'P1', VK_S_BLACK, 100), 'v');
  assert.strictEqual(winner([v, p, a], 'P1', VK_S_BLACK, 100), 'v');
  assert.strictEqual(winner([a, p], 'P1', VK_S_BLACK, 100), 'p');
  assert.strictEqual(winner([p, a], 'P1', VK_S_BLACK, 100), 'p');
});
r.test('equal price and specificity: newest created_at wins', () => {
  const older = promo({ promotion_id: 'older', created_at: '2026-01-01T00:00:00Z' });
  const newer = promo({ promotion_id: 'newer', created_at: '2026-03-01T00:00:00Z' });
  assert.strictEqual(winner([older, newer], 'P1', '', 100), 'newer');
  assert.strictEqual(winner([newer, older], 'P1', '', 100), 'newer');
});
r.test('inactive promos and filterFn are respected', () => {
  const off = promo({ promotion_id: 'off', enabled: false, discount_value: 90 });
  const future = promo({ promotion_id: 'future', starts_at: '2027-01-01T00:00:00Z', discount_value: 90 });
  const ok = promo({ promotion_id: 'ok', discount_value: 1 });
  assert.strictEqual(winner([off, future, ok], 'P1', '', 100), 'ok');
  assert.strictEqual(winner([ok], 'P1', '', 100, () => false), null);
});
r.test('pricing of the winner is returned (percent + fixed)', () => {
  const pct = promo({ discount_type: 'percent', discount_value: 25 });
  const res = be.resolveBestPromotionForLine_([pct], 'P1', '', 200, NOW);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(res.pricing)),
    { unit_base_price: 200, unit_discount_amount: 50, unit_final_price: 150 });
});

/* ---------------------------------------------------------------- 2 */
r.section('2. legacy overlap (targetsOverlap_)');

const T = {
  all: { target_type: 'all', target: [] },
  p1: { target_type: 'product', target: [{ product_id: 'P1' }] },
  p2: { target_type: 'product', target: [{ product_id: 'P2' }] },
  v1a: { target_type: 'variant', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }] },
  v1b: { target_type: 'variant', target: [{ product_id: 'P1', variant_key: VK_M_BLACK }] },
  v2a: { target_type: 'variant', target: [{ product_id: 'P2', variant_key: VK_S_BLACK }] }
};
function ov(a, b) { return be.targetsOverlap_(a, b) && be.targetsOverlap_(b, a); }

r.test('"all" overlaps everything', () => {
  assert.strictEqual(ov(T.all, T.p1), true);
  assert.strictEqual(ov(T.all, T.v1a), true);
  assert.strictEqual(ov(T.all, T.all), true);
});
r.test('product vs product: same product only', () => {
  assert.strictEqual(ov(T.p1, T.p1), true);
  assert.strictEqual(ov(T.p1, T.p2), false);
});
r.test('product vs variant: any variant of the same product', () => {
  assert.strictEqual(ov(T.p1, T.v1a), true);
  assert.strictEqual(ov(T.p1, T.v2a), false);
});
r.test('variant vs variant: same key only', () => {
  assert.strictEqual(ov(T.v1a, T.v1a), true);
  assert.strictEqual(ov(T.v1a, T.v1b), false);
  assert.strictEqual(ov(T.v1a, T.v2a), false);
});

/* ---------------------------------------------------------------- 3 */
r.section('3. legacy promotion conditions (evaluatePromotionQualified_)');

function cond(type, json) {
  return { application_mode: 'conditional', condition_type: type, condition_json: json };
}
const cartMixed = ctx([
  line('P1', VK_S_BLACK, 1),
  line('P1', VK_M_BLACK, 1),
  line('P1', VK_S_BLACK, 1),   // duplicate line of the same SKU
  line('P2', '', 2)
], 500);

r.test('direct promos always qualify', () => {
  assert.strictEqual(be.evaluatePromotionQualified_({ application_mode: 'direct' }, ctx([], 0)), true);
});
r.test('min_subtotal compares subtotal_after_promo', () => {
  assert.strictEqual(be.evaluatePromotionQualified_(cond('min_subtotal', { min_subtotal: 500 }), cartMixed), true);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('min_subtotal', { min_subtotal: 501 }), cartMixed), false);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('min_subtotal', { min_subtotal: 0 }), cartMixed), false);
});
r.test('required_products counts every variant + duplicate line of the product', () => {
  const need3 = cond('required_products', { match_mode: 'all', required_products: [{ product_id: 'P1', min_qty: 3 }] });
  const need4 = cond('required_products', { match_mode: 'all', required_products: [{ product_id: 'P1', min_qty: 4 }] });
  assert.strictEqual(be.evaluatePromotionQualified_(need3, cartMixed), true);
  assert.strictEqual(be.evaluatePromotionQualified_(need4, cartMixed), false);
});
r.test('required_products all vs any; missing match_mode = all', () => {
  const req = [{ product_id: 'P2', min_qty: 2 }, { product_id: 'P9', min_qty: 1 }];
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_products', { match_mode: 'all', required_products: req }), cartMixed), false);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_products', { match_mode: 'any', required_products: req }), cartMixed), true);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_products', { required_products: req }), cartMixed), false);
});
r.test('required_variants matches the exact key, summing duplicate lines', () => {
  const need2 = cond('required_variants', { required_variants: [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }] });
  const need3 = cond('required_variants', { required_variants: [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 3 }] });
  const other = cond('required_variants', { required_variants: [{ product_id: 'P1', variant_key: VK_S_BROWN, min_qty: 1 }] });
  assert.strictEqual(be.evaluatePromotionQualified_(need2, cartMixed), true);
  assert.strictEqual(be.evaluatePromotionQualified_(need3, cartMixed), false);
  assert.strictEqual(be.evaluatePromotionQualified_(other, cartMixed), false);
});
r.test('empty / unknown conditions never qualify; min_qty defaults to 1', () => {
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_products', { required_products: [] }), cartMixed), false);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('bogus', {}), cartMixed), false);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_products', { required_products: [{ product_id: 'P2' }] }), cartMixed), true);
});

/* ---------------------------------------------------------------- 4 */
r.section('4. legacy gift rule multipliers (evaluateGiftRule_)');

function rule(type, json) { return { condition_type: type, condition_json: json }; }
const giftCart = ctx([
  line('P1', VK_S_BLACK, 3),
  line('P1', VK_M_BLACK, 2),
  line('P2', '', 4),
  line('P1', VK_S_BLACK, 1)
], 950);

r.test('min_subtotal = floor(subtotal / min)', () => {
  assert.strictEqual(be.evaluateGiftRule_(rule('min_subtotal', { min_subtotal: 300 }), giftCart, NOW), 3);
  assert.strictEqual(be.evaluateGiftRule_(rule('min_subtotal', { min_subtotal: 1000 }), giftCart, NOW), 0);
});
r.test('required_products all = lowest completed rounds (all variants counted)', () => {
  // P1 total 6 → floor(6/2)=3 ; P2 total 4 → floor(4/3)=1  → min = 1
  const r1 = rule('required_products', { match_mode: 'all', required_products: [{ product_id: 'P1', min_qty: 2 }, { product_id: 'P2', min_qty: 3 }] });
  assert.strictEqual(be.evaluateGiftRule_(r1, giftCart, NOW), 1);
  const r2 = rule('required_products', { match_mode: 'all', required_products: [{ product_id: 'P1', min_qty: 2 }, { product_id: 'P9', min_qty: 1 }] });
  assert.strictEqual(be.evaluateGiftRule_(r2, giftCart, NOW), 0);
});
r.test('required_products any = sum of completed rounds', () => {
  const r1 = rule('required_products', { match_mode: 'any', required_products: [{ product_id: 'P1', min_qty: 2 }, { product_id: 'P2', min_qty: 3 }, { product_id: 'P9', min_qty: 1 }] });
  assert.strictEqual(be.evaluateGiftRule_(r1, giftCart, NOW), 4);
});
r.test('required_variants counts only the exact key (duplicate lines summed)', () => {
  // S/Black 3+1 = 4 → floor(4/2)=2 ; M/Black 2 → floor(2/2)=1 → all: 1, any: 3
  const req = [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }, { product_id: 'P1', variant_key: VK_M_BLACK, min_qty: 2 }];
  assert.strictEqual(be.evaluateGiftRule_(rule('required_variants', { match_mode: 'all', required_variants: req }), giftCart, NOW), 1);
  assert.strictEqual(be.evaluateGiftRule_(rule('required_variants', { match_mode: 'any', required_variants: req }), giftCart, NOW), 3);
  const brown = [{ product_id: 'P1', variant_key: VK_S_BROWN, min_qty: 1 }];
  assert.strictEqual(be.evaluateGiftRule_(rule('required_variants', { required_variants: brown }), giftCart, NOW), 0);
});
r.test('empty requirement lists give 0', () => {
  assert.strictEqual(be.evaluateGiftRule_(rule('required_products', { required_products: [] }), giftCart, NOW), 0);
  assert.strictEqual(be.evaluateGiftRule_(rule('required_variants', {}), giftCart, NOW), 0);
});

/* ---------------------------------------------------------------- 5 */
r.section('5. item reference normalization (_normalizeItemRef_)');

r.test('trims IDs and keys, and keeps only normalized fields', () => {
  const actual = be._normalizeItemRef_({ product_id: ' P1 ', variant_key: ' ' + VK_S_BLACK + ' ', extra: true });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), { product_id: 'P1', variant_key: VK_S_BLACK });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._normalizeItemRef_({ product_id: 12 }))),
    { product_id: '12', variant_key: '' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._normalizeItemRef_({ product_id: 'P1', variant_key: null }))),
    { product_id: 'P1', variant_key: '' });
});
r.test('rejects non-objects and empty product IDs', () => {
  [null, undefined, '', 17, { product_id: '  ' }, { product_id: null }, {}].forEach((raw) => {
    assert.strictEqual(be._normalizeItemRef_(raw), null);
  });
});
r.test('keeps min_qty only when present, converting without validation', () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._normalizeItemRef_({ product_id: 'P1', min_qty: '2.5' }))),
    { product_id: 'P1', variant_key: '', min_qty: 2.5 });
  [undefined, null, ''].forEach((min_qty) => {
    assert.strictEqual(Object.prototype.hasOwnProperty.call(be._normalizeItemRef_({ product_id: 'P1', min_qty }), 'min_qty'), false);
  });
  assert.strictEqual(be._normalizeItemRef_({ product_id: 'P1', min_qty: 0 }).min_qty, 0);
  assert.strictEqual(Number.isNaN(be._normalizeItemRef_({ product_id: 'P1', min_qty: 'bad' }).min_qty), true);
});

/* ---------------------------------------------------------------- 6 */
r.section('6. legacy target conversion (_legacyTargetToItems_)');

r.test('all becomes an empty all target; unknown types stay unknown', () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._legacyTargetToItems_('all', [{ product_id: 'P1' }]))),
    { target_type: 'all', target: [] });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._legacyTargetToItems_('bogus', [{ product_id: 'P1' }]))),
    { target_type: 'bogus', target: [] });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._legacyTargetToItems_(null, []))),
    { target_type: '', target: [] });
});
r.test('product forces empty variant keys and drops invalid entries without mutation', () => {
  const input = [{ product_id: ' P1 ', variant_key: VK_S_BLACK, min_qty: '2' }, { product_id: 'P2' }, null, { product_id: ' ' }];
  const before = JSON.stringify(input);
  const actual = be._legacyTargetToItems_('product', input);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), {
    target_type: 'items', target: [{ product_id: 'P1', variant_key: '', min_qty: 2 }, { product_id: 'P2', variant_key: '' }]
  });
  assert.strictEqual(JSON.stringify(input), before);
  assert.notStrictEqual(actual.target[0], input[0]);
});
r.test('variant keeps keys, and items normalizes its entries', () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._legacyTargetToItems_('variant', [
    { product_id: 'P1', variant_key: VK_S_BLACK }, { product_id: 'P2', variant_key: '' }
  ]))), { target_type: 'items', target: [
    { product_id: 'P1', variant_key: VK_S_BLACK }, { product_id: 'P2', variant_key: '' }
  ] });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._legacyTargetToItems_('items', [
    { product_id: ' P1 ', variant_key: ' ' + VK_M_BLACK + ' ' }, { product_id: '' }
  ]))), { target_type: 'items', target: [{ product_id: 'P1', variant_key: VK_M_BLACK }] });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._legacyTargetToItems_('items', null))),
    { target_type: 'items', target: [] });
});

/* ---------------------------------------------------------------- 7 */
r.section('7. legacy condition conversion (_legacyConditionToItems_)');

r.test('min_subtotal keeps a shallow copy and accepts JSON strings', () => {
  const source = { min_subtotal: 300, metadata: { note: 'kept' } };
  const actual = be._legacyConditionToItems_('min_subtotal', source);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), { condition_type: 'min_subtotal', condition_json: source });
  assert.notStrictEqual(actual.condition_json, source);
  assert.strictEqual(actual.condition_json.metadata, source.metadata);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._legacyConditionToItems_('min_subtotal', '{"min_subtotal":400}'))),
    { condition_type: 'min_subtotal', condition_json: { min_subtotal: 400 } });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._legacyConditionToItems_('min_subtotal', null))),
    { condition_type: 'min_subtotal', condition_json: {} });
});
r.test('required_products forces product-wide refs, preserves quantities, and does not mutate input', () => {
  const source = { match_mode: 'any', required_products: [
    { product_id: ' P1 ', variant_key: VK_S_BLACK, min_qty: '3' }, { product_id: 'P2' }, { product_id: '' }
  ] };
  const before = JSON.stringify(source);
  const actual = be._legacyConditionToItems_('required_products', source);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), { condition_type: 'required_items', condition_json: {
    match_mode: 'any', required_items: [{ product_id: 'P1', variant_key: '', min_qty: 3 }, { product_id: 'P2', variant_key: '' }]
  } });
  assert.strictEqual(JSON.stringify(source), before);
  assert.notStrictEqual(actual.condition_json.required_items[0], source.required_products[0]);
});
r.test('required_variants keeps exact keys, with match_mode defaulting to all', () => {
  const actual = be._legacyConditionToItems_('required_variants', { match_mode: 'invalid', required_variants: [
    { product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }, null
  ] });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), { condition_type: 'required_items', condition_json: {
    match_mode: 'all', required_items: [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }]
  } });
});
r.test('required_items parses strings and normalizes entries without defaulting min_qty', () => {
  const actual = be._legacyConditionToItems_('required_items', JSON.stringify({
    match_mode: 'any', required_items: [{ product_id: ' P1 ', variant_key: ' ' + VK_M_BLACK + ' ' }, { product_id: null }]
  }));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), { condition_type: 'required_items', condition_json: {
    match_mode: 'any', required_items: [{ product_id: 'P1', variant_key: VK_M_BLACK }]
  } });
});
r.test('invalid JSON and unknown conditions return safe empty condition data', () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._legacyConditionToItems_('required_items', '{bad'))),
    { condition_type: 'required_items', condition_json: { match_mode: 'all', required_items: [] } });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(be._legacyConditionToItems_('unknown', { required_items: [{ product_id: 'P1' }] }))),
    { condition_type: 'unknown', condition_json: {} });
});

/* ---------------------------------------------------------------- 8 */
r.section('8. item reference matching (_itemRefMatches_)');

r.test('empty or missing key matches any variant of its product', () => {
  assert.strictEqual(be._itemRefMatches_({ product_id: 'P1', variant_key: '' }, 'P1', VK_S_BLACK), true);
  assert.strictEqual(be._itemRefMatches_({ product_id: 'P1' }, 'P1', ''), true);
  assert.strictEqual(be._itemRefMatches_({ product_id: 'P1', variant_key: '' }, 'P2', VK_S_BLACK), false);
});
r.test('specific key matches only that product and combination', () => {
  const ref = { product_id: 'P1', variant_key: VK_S_BLACK };
  assert.strictEqual(be._itemRefMatches_(ref, 'P1', VK_S_BLACK), true);
  assert.strictEqual(be._itemRefMatches_(ref, 'P1', VK_M_BLACK), false);
  assert.strictEqual(be._itemRefMatches_(ref, 'P1', ''), false);
  assert.strictEqual(be._itemRefMatches_(ref, 'P2', VK_S_BLACK), false);
});

/* ---------------------------------------------------------------- 9 */
r.section('9. item reference rank (_itemRefRank_)');

r.test('non-empty string keys rank 3; product-wide or non-string keys rank 2', () => {
  assert.strictEqual(be._itemRefRank_({ variant_key: VK_S_BLACK }), 3);
  assert.strictEqual(be._itemRefRank_({ variant_key: '' }), 2);
  assert.strictEqual(be._itemRefRank_({}), 2);
  assert.strictEqual(be._itemRefRank_({ variant_key: 1 }), 2);
});

/* ---------------------------------------------------------------- 10 */
r.section('10. item reference quantity (_itemRefQty_)');

r.test('exact key sums duplicate matching lines only', () => {
  const items = [line('P1', VK_S_BLACK, 2), line('P1', VK_S_BLACK, 3), line('P1', VK_M_BLACK, 4), line('P2', VK_S_BLACK, 5)];
  assert.strictEqual(be._itemRefQty_({ product_id: 'P1', variant_key: VK_S_BLACK }, items), 5);
  assert.strictEqual(be._itemRefQty_({ product_id: 'P1', variant_key: VK_S_BROWN }, items), 0);
});
r.test('empty key sums all variants and product-only lines', () => {
  const items = [line('P1', VK_S_BLACK, 2), line('P1', VK_M_BLACK, 3), line('P1', '', 4), line('P2', '', 9)];
  assert.strictEqual(be._itemRefQty_({ product_id: 'P1', variant_key: '' }, items), 9);
  assert.strictEqual(be._itemRefQty_({ product_id: 'P1' }, items), 9);
});
r.test('coerces quantities with Number and returns zero for non-array items', () => {
  assert.strictEqual(be._itemRefQty_({ product_id: 'P1' }, [line('P1', '', '2'), line('P1', '', 0)]), 2);
  assert.strictEqual(be._itemRefQty_({ product_id: 'P1' }, null), 0);
  assert.strictEqual(be._itemRefQty_({ product_id: 'P1' }, {}), 0);
});

/* ---------------------------------------------------------------- 11 */
r.section('11. item reference overlap (_itemRefsOverlap_)');

r.test('product-wide refs overlap each other and every key of that product', () => {
  const root = { product_id: 'P1', variant_key: '' };
  const missing = { product_id: 'P1' };
  const black = { product_id: 'P1', variant_key: VK_S_BLACK };
  assert.strictEqual(be._itemRefsOverlap_(root, root), true);
  assert.strictEqual(be._itemRefsOverlap_(root, missing), true);
  assert.strictEqual(be._itemRefsOverlap_(root, black), true);
  assert.strictEqual(be._itemRefsOverlap_(black, root), true);
});
r.test('specific refs overlap the same key, but not another key or product', () => {
  const black = { product_id: 'P1', variant_key: VK_S_BLACK };
  assert.strictEqual(be._itemRefsOverlap_(black, { product_id: 'P1', variant_key: VK_S_BLACK }), true);
  assert.strictEqual(be._itemRefsOverlap_(black, { product_id: 'P1', variant_key: VK_M_BLACK }), false);
  assert.strictEqual(be._itemRefsOverlap_(black, { product_id: 'P2', variant_key: VK_S_BLACK }), false);
  assert.strictEqual(be._itemRefsOverlap_({ product_id: 'P1', variant_key: '' }, { product_id: 'P2', variant_key: '' }), false);
});

/* ---------------------------------------------------------------- 12 */
r.section('12. items target matching and winner');

r.test('mixed whole-product and exact-variant entries match their own lines', () => {
  const target = [{ product_id: 'P2', variant_key: '' }, { product_id: 'P1', variant_key: VK_S_BLACK }];
  const p = promo({ promotion_id: 'mixed', target_type: 'items', target });
  const before = JSON.stringify(p);
  assert.strictEqual(be.promoMatchesTarget_(p, 'P2', ''), true);
  assert.strictEqual(be.promoMatchesTarget_(p, 'P2', VK_M_BLACK), true);
  assert.strictEqual(be.promoMatchesTarget_(p, 'P1', VK_S_BLACK), true);
  assert.strictEqual(be.promoMatchesTarget_(p, 'P1', VK_S_BROWN), false);
  assert.strictEqual(be.promoMatchesTarget_(p, 'P1', ''), false);
  assert.strictEqual(be._promoMatchRank_(p, 'P2', VK_M_BLACK), 2);
  assert.strictEqual(be._promoMatchRank_(p, 'P1', VK_S_BLACK), 3);
  assert.strictEqual(be._promoMatchRank_(p, 'P1', VK_S_BROWN), 0);
  assert.strictEqual(JSON.stringify(p), before);
});
r.test('new items shapes preserve all, product, and variant matching', () => {
  const product = promo({ promotion_id: 'product', target_type: 'items', target: [{ product_id: 'P1', variant_key: '' }] });
  const variant = promo({ promotion_id: 'variant', target_type: 'items', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }] });
  assert.strictEqual(winner([product], 'P1', '', 100), 'product');
  assert.strictEqual(winner([product], 'P1', VK_S_BROWN, 100), 'product');
  assert.strictEqual(winner([product], 'P2', '', 100), null);
  assert.strictEqual(winner([variant], 'P1', VK_S_BLACK, 100), 'variant');
  assert.strictEqual(winner([variant], 'P1', VK_S_BROWN, 100), null);
  assert.strictEqual(winner([variant], 'P1', '', 100), null);
});
r.test('best price then matched rank then newest creation wins', () => {
  const all = promo({ promotion_id: 'all', created_at: '2026-04-01T00:00:00Z' });
  const whole = promo({ promotion_id: 'whole', target_type: 'items', target: [{ product_id: 'P1', variant_key: '' }], created_at: '2026-03-01T00:00:00Z' });
  const exact = promo({ promotion_id: 'exact', target_type: 'items', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }], created_at: '2026-02-01T00:00:00Z' });
  assert.strictEqual(winner([all, whole, exact], 'P1', VK_S_BLACK, 100), 'exact');
  assert.strictEqual(winner([exact, whole, all], 'P1', VK_S_BLACK, 100), 'exact');
  assert.strictEqual(winner([all, whole], 'P1', VK_S_BLACK, 100), 'whole');
  const stronger = promo({ promotion_id: 'stronger', discount_value: 20 });
  assert.strictEqual(winner([exact, stronger], 'P1', VK_S_BLACK, 100), 'stronger');
  const newerWhole = promo({ promotion_id: 'newerWhole', target_type: 'items', target: [{ product_id: 'P1', variant_key: '' }], created_at: '2026-05-01T00:00:00Z' });
  assert.strictEqual(winner([whole, newerWhole], 'P1', '', 100), 'newerWhole');
});

/* ---------------------------------------------------------------- 13 */
r.section('13. items target overlap');

r.test('whole product overlaps any variant of that product', () => {
  const root = { target_type: 'items', target: [{ product_id: 'P1', variant_key: '' }] };
  const exact = { target_type: 'items', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }] };
  assert.strictEqual(ov(root, exact), true);
  assert.strictEqual(ov(root, T.p2), false);
  assert.strictEqual(ov(root, T.all), true);
});
r.test('different exact variants do not overlap', () => {
  const a = { target_type: 'items', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }] };
  const b = { target_type: 'items', target: [{ product_id: 'P1', variant_key: VK_S_BROWN }] };
  assert.strictEqual(ov(a, b), false);
  assert.strictEqual(ov(a, T.v1a), true);
});
r.test('mixed items overlap a legacy product through one entry', () => {
  const mixed = { target_type: 'items', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }, { product_id: 'P2', variant_key: '' }] };
  const before = JSON.stringify(mixed);
  assert.strictEqual(ov(mixed, T.p2), true);
  assert.strictEqual(ov(mixed, T.v1b), false);
  assert.strictEqual(JSON.stringify(mixed), before);
});

/* ---------------------------------------------------------------- 14 */
r.section('14. required_items promotion conditions');

r.test('new shape preserves product-wide and exact-variant quantity checks', () => {
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { required_items: [{ product_id: 'P1', variant_key: '', min_qty: 3 }] }), cartMixed), true);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { required_items: [{ product_id: 'P1', variant_key: '', min_qty: 4 }] }), cartMixed), false);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { required_items: [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }] }), cartMixed), true);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { required_items: [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 3 }] }), cartMixed), false);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { required_items: [] }), cartMixed), false);
});
r.test('mixed refs support all, any, duplicate lines, and default min_qty', () => {
  const refs = [{ product_id: 'P1', variant_key: '', min_qty: 3 }, { product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }];
  const before = JSON.stringify(refs);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { match_mode: 'all', required_items: refs }), cartMixed), true);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { required_items: refs }), cartMixed), true);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { match_mode: 'any', required_items: [refs[0], { product_id: 'P9' }] }), cartMixed), true);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { match_mode: 'all', required_items: [refs[0], { product_id: 'P9' }] }), cartMixed), false);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { required_items: [{ product_id: 'P2', variant_key: '' }] }), cartMixed), true);
  assert.strictEqual(be.evaluatePromotionQualified_(cond('required_items', { required_items: [{ product_id: 'P1', variant_key: VK_S_BROWN }] }), cartMixed), false);
  assert.strictEqual(JSON.stringify(refs), before);
  assert.strictEqual(be._itemRefsRequiredMet_([], 'any', cartMixed), false);
});
r.test('legacy matcher wrapper keeps product-wide and exact-variant behavior', () => {
  assert.strictEqual(be._promoRequiredMet_([{ product_id: 'P1', variant_key: VK_S_BROWN, min_qty: 3 }], 'all', cartMixed, false), true);
  assert.strictEqual(be._promoRequiredMet_([{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }], 'all', cartMixed, true), true);
});

/* ---------------------------------------------------------------- 15 */
r.section('15. required_items gift multipliers');

r.test('new shape preserves legacy whole-product and exact-variant rounds', () => {
  const products = [{ product_id: 'P1', variant_key: '', min_qty: 2 }, { product_id: 'P2', variant_key: '', min_qty: 3 }];
  assert.strictEqual(be.evaluateGiftRule_(rule('required_items', { match_mode: 'all', required_items: products }), giftCart, NOW), 1);
  assert.strictEqual(be.evaluateGiftRule_(rule('required_items', { match_mode: 'any', required_items: products }), giftCart, NOW), 4);
  const variants = [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }, { product_id: 'P1', variant_key: VK_M_BLACK, min_qty: 2 }];
  assert.strictEqual(be.evaluateGiftRule_(rule('required_items', { match_mode: 'all', required_items: variants }), giftCart, NOW), 1);
  assert.strictEqual(be.evaluateGiftRule_(rule('required_items', { match_mode: 'any', required_items: variants }), giftCart, NOW), 3);
});
r.test('mixed refs use min rounds for all and sum rounds for any', () => {
  const refs = [{ product_id: 'P1', variant_key: '', min_qty: 2 }, { product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }];
  const mixed = rule('required_items', { match_mode: 'all', required_items: refs });
  const before = JSON.stringify(mixed);
  assert.strictEqual(be.evaluateRequiredItemsGiftRule_(mixed, giftCart), 2);
  assert.strictEqual(be.evaluateGiftRule_(rule('required_items', { match_mode: 'any', required_items: refs }), giftCart, NOW), 5);
  assert.strictEqual(be.evaluateGiftRule_(rule('required_items', { required_items: [refs[0], { product_id: 'P9' }] }), giftCart, NOW), 0);
  assert.strictEqual(be.evaluateGiftRule_(rule('required_items', { required_items: [{ product_id: 'P2', variant_key: '' }] }), giftCart, NOW), 4);
  assert.strictEqual(be.evaluateGiftRule_(rule('required_items', { required_items: [] }), giftCart, NOW), 0);
  assert.strictEqual(JSON.stringify(mixed), before);
});

/* ---------------------------------------------------------------- 16 */
r.section('16. unified promotion save validation');

function plain(value) { return JSON.parse(JSON.stringify(value)); }
function savePromo(fields, isUpdate) {
  return be.validatePromotionPayload_(Object.assign({
    name: 'ลดราคา', discount_type: 'fixed', discount_value: 10,
    target_type: 'all', target: [], application_mode: 'direct'
  }, fields), !!isUpdate);
}
function required(type, refs, matchMode) {
  const json = { match_mode: matchMode || 'all' };
  json[type] = refs;
  return { application_mode: 'conditional', condition_type: type, condition_json: json };
}

r.test('legacy product and variant targets save as items; mixed items keep order', () => {
  const product = savePromo({ target_type: 'product', target: [{ product_id: 'P2' }] });
  const variant = savePromo({ target_type: 'variant', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }] });
  const mixed = savePromo({ target_type: 'items', target: [
    { product_id: 'P2', variant_key: '' }, { product_id: 'P1', variant_key: VK_S_BLACK }
  ] });
  [product, variant, mixed].forEach((result) => assert.strictEqual(result.ok, true, result.error));
  assert.deepStrictEqual(plain([product.value.target_type, product.value.target]), ['items', [{ product_id: 'P2', variant_key: '' }]]);
  assert.deepStrictEqual(plain(variant.value.target), [{ product_id: 'P1', variant_key: VK_S_BLACK }]);
  assert.deepStrictEqual(plain(mixed.value.target), [
    { product_id: 'P2', variant_key: '' }, { product_id: 'P1', variant_key: VK_S_BLACK }
  ]);
});
r.test('target rejects whole plus variant and duplicate; condition accepts whole plus variant', () => {
  const both = [{ product_id: 'P1', variant_key: '' }, { product_id: 'P1', variant_key: VK_S_BLACK }];
  assert.strictEqual(savePromo({ target_type: 'items', target: both }).error,
    '"เสื้อ" ถูกเลือกทั้งแบบทุกตัวเลือกและแบบเจาะจงตัวเลือก กรุณาเลือกอย่างใดอย่างหนึ่ง');
  assert.strictEqual(savePromo({ target_type: 'items', target: [both[0], both[0]] }).error,
    '"เสื้อ (ทุกตัวเลือก)" ถูกเลือกซ้ำ');
  const conditional = savePromo(required('required_items', [
    { product_id: 'P1', variant_key: '', min_qty: 2 },
    { product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 1 }
  ]));
  assert.strictEqual(conditional.ok, true, conditional.error);
  assert.strictEqual(conditional.value.condition_json.required_items.length, 2);
  assert.strictEqual(savePromo(required('required_items', [
    { product_id: 'P2', min_qty: 1 }, { product_id: 'P2', min_qty: 2 }
  ])).error, '"แก้ว (ทุกตัวเลือก)" ถูกเลือกซ้ำ');
});
r.test('shared item validator checks empty, malformed, missing, stale, and quantity', () => {
  const map = { P1: products[0], P2: products[1] };
  const opts = { withQty: false, forbidWholeAndVariantSameProduct: true, emptyMessage: 'กรุณาเลือก' };
  assert.strictEqual(be._validateItemRefs_(null, map, opts).error, 'กรุณาเลือก');
  assert.strictEqual(be._validateItemRefs_([null], map, opts).error, 'ข้อมูลสินค้าไม่ถูกต้อง');
  assert.strictEqual(be._validateItemRefs_([{ product_id: 'P9' }], map, opts).error,
    'ไม่พบสินค้าที่เลือก (รหัส P9) อาจถูกลบไปแล้ว');
  assert.strictEqual(be._validateItemRefs_([{ product_id: 'P1', variant_key: 'Color=Green|Size=S' }], map, opts).error,
    'ตัวเลือก "Green / S" ของ "เสื้อ" ไม่มีอยู่แล้ว กรุณาเลือกใหม่');
  assert.strictEqual(be._validateItemRefs_([{ product_id: 'P2', variant_key: VK_S_BLACK }], map, opts).ok, false);
  assert.strictEqual(be._variantKeyLabel_(VK_S_BLACK), 'Black / S');
  assert.strictEqual(be._variantKeyLabel_(''), '');
  [undefined, 0, -1, 1.5, 'bad'].forEach((qty) => {
    assert.strictEqual(be._validateItemRefs_([{ product_id: 'P2', min_qty: qty }], map,
      { withQty: true, forbidWholeAndVariantSameProduct: false, emptyMessage: 'ว่าง' }).error,
    'จำนวนขั้นต่ำของ "แก้ว" ต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป');
  });
});
r.test('promotion validation rejects stale keys and unknown products', () => {
  assert.strictEqual(savePromo({ target_type: 'items', target: [null] }).error, 'ข้อมูลสินค้าไม่ถูกต้อง');
  assert.strictEqual(savePromo(required('required_items', [null])).error, 'ข้อมูลสินค้าไม่ถูกต้อง');
  assert.strictEqual(savePromo({ target_type: 'items', target: [{ product_id: 'P9' }] }).error,
    'ไม่พบสินค้าที่เลือก (รหัส P9) อาจถูกลบไปแล้ว');
  assert.strictEqual(savePromo({ target_type: 'items', target: [{ product_id: 'P1', variant_key: 'Color=Green|Size=S' }] }).error,
    'ตัวเลือก "Green / S" ของ "เสื้อ" ไม่มีอยู่แล้ว กรุณาเลือกใหม่');
  assert.strictEqual(savePromo({ target_type: 'items', target: [] }).error,
    'กรุณาเลือกสินค้าที่ได้รับส่วนลดอย่างน้อย 1 รายการ');
  assert.strictEqual(savePromo(required('required_items', [{ product_id: 'P2', min_qty: 0 }])).error,
    'จำนวนขั้นต่ำของ "แก้ว" ต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป');
});
r.test('legacy conditions save as required_items, including merged legacy updates', () => {
  const rp = savePromo(required('required_products', [{ product_id: 'P2', min_qty: '2' }], 'any'));
  const rv = savePromo(required('required_variants', [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 3 }]));
  assert.strictEqual(rp.ok, true, rp.error);
  assert.strictEqual(rv.ok, true, rv.error);
  assert.deepStrictEqual(plain(rp.value.condition_json), {
    match_mode: 'any', required_items: [{ product_id: 'P2', variant_key: '', min_qty: 2 }]
  });
  assert.strictEqual(rv.value.condition_type, 'required_items');
  assert.deepStrictEqual(plain(rv.value.condition_json.required_items),
    [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 3 }]);
  const update = savePromo(Object.assign({ target_type: 'product', target: [{ product_id: 'P2' }] },
    required('required_products', [{ product_id: 'P2', min_qty: 1 }])), true);
  assert.strictEqual(update.ok, true, update.error);
  assert.strictEqual(update.value.target_type, 'items');
  assert.strictEqual(update.value.condition_type, 'required_items');
});
r.test('order_total still forces all and clears target', () => {
  const result = savePromo(Object.assign({
    discount_scope: 'order_total', target_type: 'items', target: [{ product_id: 'P9' }]
  }, required('required_items', [{ product_id: 'P2', min_qty: 1 }])));
  assert.strictEqual(result.ok, true, result.error);
  assert.deepStrictEqual(plain([result.value.target_type, result.value.target]), ['all', []]);
});

/* ---------------------------------------------------------------- 17 */
r.section('17. gift save contract and summaries');

const giftContext = { giftMap: { G1: { gift_id: 'G1', stock: 10 } }, productMap: { P1: products[0], P2: products[1] } };
function giftPayload(type, json) {
  return { name: 'แถม', gift_id: 'G1', gift_qty: 1, condition_type: type, condition_json: json };
}
r.test('required_items contract reports each new code', () => {
  assert.deepStrictEqual(plain(be._giftRuleContractErrors_(giftPayload('required_items', { required_items: [] }), giftContext)),
    ['REQUIRED_ITEMS_EMPTY']);
  const refs = [
    { product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 0 },
    { product_id: 'P9', min_qty: 1 },
    { product_id: 'P1', variant_key: 'Color=Green|Size=S', min_qty: 1 },
    { product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 1 }
  ];
  const errors = plain(be._giftRuleContractErrors_(giftPayload('required_items', { required_items: refs }), giftContext));
  assert.deepStrictEqual(errors, [
    'REQUIRED_ITEM_MIN_QTY_MUST_BE_POSITIVE_INTEGER:0',
    'REQUIRED_ITEM_PRODUCT_NOT_FOUND:P9',
    'REQUIRED_ITEM_VARIANT_KEY_INVALID:P1:Color=Green|Size=S',
    'REQUIRED_ITEM_DUPLICATE:P1|' + VK_S_BLACK
  ]);
  assert.deepStrictEqual(plain(be._giftRuleContractErrors_(giftPayload('required_items', {
    required_items: [{ product_id: 'P2', variant_key: '', min_qty: 1 }]
  }), giftContext)), []);
});
r.test('legacy gift contracts retain old codes and save converts all list types', () => {
  assert.deepStrictEqual(plain(be._giftRuleContractErrors_(giftPayload('required_variants', {
    required_variants: [{ product_id: 'P2', variant_key: VK_S_BLACK, min_qty: 1 }]
  }), giftContext)), ['REQUIRED_VARIANT_PRODUCT_HAS_NO_VARIANTS:P2']);
  ['required_products', 'required_variants', 'required_items'].forEach((type) => {
    const ref = { product_id: type === 'required_products' ? 'P2' : 'P1', min_qty: '2' };
    if (type !== 'required_products') ref.variant_key = VK_S_BLACK;
    const json = { match_mode: 'any' };
    json[type] = [ref];
    const result = be._validateGiftRulePayload_(giftPayload(type, json), false);
    assert.strictEqual(result.ok, true, result.error);
    assert.strictEqual(result.value.condition_type, 'required_items');
    assert.deepStrictEqual(plain(result.value.condition_json.required_items), [{
      product_id: ref.product_id, variant_key: ref.variant_key || '', min_qty: 2
    }]);
  });
});
r.test('required_items summary and details show product and variant entries', () => {
  const gift = rule('required_items', { match_mode: 'all', required_items: [
    { product_id: 'P2', variant_key: '', min_qty: 2 },
    { product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 1 }
  ] });
  assert.strictEqual(be.formatGiftConditionSummary_(gift), 'ซื้อสินค้าที่กำหนดครบทั้ง 2 รายการ');
  const details = plain(be.formatGiftConditionDetails_(gift, giftContext.productMap));
  assert.deepStrictEqual(details.map((d) => d.type), ['product', 'variant']);
  assert.strictEqual(details[0].title, 'แก้ว');
  assert.strictEqual(details[1].variant_key, VK_S_BLACK);
});

/* ---------------------------------------------------------------- 18 */
r.section('18. read-only promotion stale warnings');
r.test('legacy and new target and condition references produce Thai warnings', () => {
  const map = giftContext.productMap;
  const legacy = {
    target_type: 'variant', target: [{ product_id: 'P1', variant_key: 'Color=Green|Size=S' }],
    condition_type: 'required_products', condition_json: { required_products: [{ product_id: 'P9', min_qty: 1 }] }
  };
  const modern = {
    target_type: 'items', target: [{ product_id: 'P9', variant_key: '' }],
    condition_type: 'required_items', condition_json: { required_items: [{ product_id: 'P1', variant_key: 'Color=Green|Size=S', min_qty: 1 }] }
  };
  assert.strictEqual(be._promotionStaleRefs_(legacy, map).length, 2);
  assert.strictEqual(be._promotionStaleRefs_(modern, map).length, 2);
  assert.match(be._promotionStaleRefs_(legacy, map).join(' '), /ไม่มีอยู่แล้ว/);
  assert.deepStrictEqual(plain(be._promotionStaleRefs_({ target_type: 'all', target: [], condition_type: '' }, map)), []);
});
r.test('list and get RPCs decorate without mutating stored promotions', () => {
  rpcPromos = [Object.assign({ promotion_id: 'stale', name: 'sale' }, {
    target_type: 'product', target: [{ product_id: 'P9' }], condition_type: ''
  })];
  const before = JSON.stringify(rpcPromos);
  const list = be.listPromotionsRpc('token', {});
  const one = be.getPromotionRpc('token', 'stale');
  assert.strictEqual(list.ok, true, list.error);
  assert.strictEqual(one.ok, true, one.error);
  assert.strictEqual(list.promotions[0].validation_warnings.length, 1);
  assert.deepStrictEqual(plain(one.promotion.validation_warnings), plain(list.promotions[0].validation_warnings));
  assert.strictEqual(JSON.stringify(rpcPromos), before);
});

/* ---------------------------------------------------------------- 19 */
r.section('19. unified item near-miss details');

r.test('whole-product refs sum variants and duplicate lines; keyed refs count only their key', () => {
  const cart = [
    line('P1', VK_S_BLACK, 1), line('P1', VK_M_BLACK, 1),
    line('P1', VK_S_BLACK, 1), line('P2', '', 1)
  ];
  const refs = [
    { product_id: 'P1', variant_key: '', min_qty: 5 },
    { product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 3 },
    { product_id: 'P9', variant_key: '' },
    { product_id: 'P2', variant_key: '', min_qty: 1 }
  ];
  assert.deepStrictEqual(plain(be._itemRefsNearMiss_(refs, 'any', cart, giftContext.productMap)), {
    type: 'required_items', match_mode: 'any', missing: [
      { product_id: 'P1', title: products[0].title, variant_key: '', need: 2, have: 3, min_qty: 5 },
      { product_id: 'P1', title: products[0].title, variant_key: VK_S_BLACK, need: 1, have: 2, min_qty: 3 },
      { product_id: 'P9', title: 'P9', variant_key: '', need: 1, have: 0, min_qty: 1 }
    ]
  });
});
r.test('returns null when every reference is met', () => {
  assert.strictEqual(be._itemRefsNearMiss_([
    { product_id: 'P1', variant_key: '', min_qty: 3 },
    { product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }
  ], 'all', [line('P1', VK_S_BLACK, 2), line('P1', VK_M_BLACK, 1)], giftContext.productMap), null);
});

/* ---------------------------------------------------------------- 20 */
r.section('20. public promotion target descriptors');

r.test('legacy product, legacy variant, and items targets use unified item shape', () => {
  const map = giftContext.productMap;
  assert.deepStrictEqual(plain(be._promoTargetDescriptor_({
    target_type: 'product', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }]
  }, map)), { target_type: 'items', items: [
    { product_id: 'P1', title: products[0].title, variant_key: '' }
  ] });
  assert.deepStrictEqual(plain(be._promoTargetDescriptor_({
    target_type: 'variant', target: [{ product_id: 'P1', variant_key: VK_S_BLACK }]
  }, map)), { target_type: 'items', items: [
    { product_id: 'P1', title: products[0].title, variant_key: VK_S_BLACK }
  ] });
  assert.deepStrictEqual(plain(be._promoTargetDescriptor_({
    target_type: 'items', target: [{ product_id: 'P2' }, { product_id: 'P9', variant_key: VK_S_BROWN }]
  }, map)), { target_type: 'items', items: [
    { product_id: 'P2', title: products[1].title, variant_key: '' },
    { product_id: 'P9', title: 'P9', variant_key: VK_S_BROWN }
  ] });
});
r.test('all and unknown targets keep empty item lists', () => {
  assert.deepStrictEqual(plain(be._promoTargetDescriptor_({ target_type: 'all', target: [] }, {})),
    { target_type: 'all', items: [] });
  assert.deepStrictEqual(plain(be._promoTargetDescriptor_({ target_type: 'other', target: [] }, {})),
    { target_type: 'other', items: [] });
});

/* ---------------------------------------------------------------- 21 */
r.section('21. public promotion condition descriptors');

r.test('legacy required_products and required_variants use required_items', () => {
  const map = giftContext.productMap;
  assert.deepStrictEqual(plain(be._promoConditionDescriptor_({
    condition_type: 'required_products', condition_json: {
      match_mode: 'any', required_products: [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: '3' }]
    }
  }, map)), { condition_type: 'required_items', match_mode: 'any', required_items: [
    { product_id: 'P1', title: products[0].title, variant_key: '', min_qty: 3 }
  ] });
  assert.deepStrictEqual(plain(be._promoConditionDescriptor_({
    condition_type: 'required_variants', condition_json: {
      required_variants: [{ product_id: 'P1', variant_key: VK_S_BLACK, min_qty: 2 }]
    }
  }, map)), { condition_type: 'required_items', match_mode: 'all', required_items: [
    { product_id: 'P1', title: products[0].title, variant_key: VK_S_BLACK, min_qty: 2 }
  ] });
});
r.test('required_items defaults quantity and resolves missing product titles', () => {
  assert.deepStrictEqual(plain(be._promoConditionDescriptor_({
    condition_type: 'required_items', condition_json: {
      match_mode: 'any', required_items: [{ product_id: 'P9', variant_key: VK_S_BROWN }]
    }
  }, giftContext.productMap)), { condition_type: 'required_items', match_mode: 'any', required_items: [
    { product_id: 'P9', title: 'P9', variant_key: VK_S_BROWN, min_qty: 1 }
  ] });
});
r.test('min_subtotal and unknown conditions preserve their public contract', () => {
  assert.deepStrictEqual(plain(be._promoConditionDescriptor_({
    condition_type: 'min_subtotal', condition_json: { min_subtotal: '350' }
  }, {})), { condition_type: 'min_subtotal', min_subtotal: 350 });
  assert.deepStrictEqual(plain(be._promoConditionDescriptor_({ condition_type: 'other', condition_json: {} }, {})),
    { condition_type: 'other' });
});

r.section('partial update condition type (_conditionTypeForPatch_)');
r.test('infers the type from a patch that sends condition_json only', () => {
  assert.strictEqual(be._conditionTypeForPatch_({ condition_json: { required_products: [{ product_id: 'P1', min_qty: 1 }] } }), 'required_products');
  assert.strictEqual(be._conditionTypeForPatch_({ condition_json: { required_variants: [] } }), 'required_variants');
  assert.strictEqual(be._conditionTypeForPatch_({ condition_json: JSON.stringify({ required_items: [] }) }), 'required_items');
  assert.strictEqual(be._conditionTypeForPatch_({ condition_json: { min_subtotal: 500 } }), 'min_subtotal');
});
r.test('leaves the stored type alone when the patch sets a type or no condition', () => {
  assert.strictEqual(be._conditionTypeForPatch_({ condition_type: 'required_items', condition_json: { required_products: [] } }), undefined);
  assert.strictEqual(be._conditionTypeForPatch_({ gift_qty: 2 }), undefined);
  assert.strictEqual(be._conditionTypeForPatch_({ condition_json: 'not json' }), undefined);
  assert.strictEqual(be._conditionTypeForPatch_(null), undefined);
});

r.done();
