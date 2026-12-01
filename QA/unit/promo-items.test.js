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
const { loadBackend } = require('./lib/loadBackend');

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
  'evaluateGiftRule_'
];

const be = loadBackend(BACKEND_FUNCTIONS);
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

r.done();
