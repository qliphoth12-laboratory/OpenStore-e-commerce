'use strict';
// Security hardening contracts: HTML-tag rejection (stored XSS) and the
// unpaid-order payment deadline used by the auto-cancel sweep.
const assert = require('assert');
const { loadBackend } = require('./lib/loadBackend');
const { createRunner } = require('./lib/runner');

const be = loadBackend(['rejectHtmlTags_', 'computePaymentDueAtMs_', 'getUnpaidHoldHours_', '_countSlipUploads_', '_isAutoCancelledOrder_'],
  { numericVars: ['UNPAID_HOLD_DEFAULT_HRS'], globals: { SLIP_UPLOAD_NOTE: 'ลูกค้าอัปโหลดสลิปชำระเงิน' } });
const t = createRunner('Security hardening');

t.section('rejectHtmlTags_');
t.test('rejects an unterminated tag (browser closes it with the next ">")', () => {
  ['<img src=x onerror=alert(1) ', '<svg onload=alert(1)', '</div', '<!--', '<?xml', '<a href=javascript:alert(1)']
    .forEach((v) => assert.ok(be.rejectHtmlTags_(v, 'f'), 'should reject: ' + v));
});
t.test('still rejects complete tags', () => {
  ['<b>x</b>', '<script>alert(1)</script>', 'ชื่อ<img src=x>'].forEach((v) => assert.ok(be.rejectHtmlTags_(v, 'f'), v));
});
t.test('allows plain-text "<" that cannot start a tag', () => {
  ['ราคา < 100', 'a < b', '3<4', 'a<3', '<= 5', '< ไทย', 'หัวใจ <3', ''].forEach((v) => assert.strictEqual(be.rejectHtmlTags_(v, 'f'), null, v));
});

t.section('unpaid-order expiry');
const H = 3600000;
const created = '2026-12-01T00:00:00.000Z';
const createdMs = Date.parse(created);
t.test('deadline = created_at + hours when the feature predates the order', () => {
  assert.strictEqual(be.computePaymentDueAtMs_(created, 24, '2026-11-01T00:00:00.000Z'), createdMs + 24 * H);
});
t.test('orders older than the feature get a full window from UNPAID_HOLD_SINCE', () => {
  const since = '2026-12-10T00:00:00.000Z';
  assert.strictEqual(be.computePaymentDueAtMs_(created, 24, since), Date.parse(since) + 24 * H);
});
t.test('no deadline when off or created_at is unreadable (never cancel on bad data)', () => {
  assert.strictEqual(be.computePaymentDueAtMs_(created, 0, ''), 0);
  assert.strictEqual(be.computePaymentDueAtMs_('', 24, ''), 0);
  assert.strictEqual(be.computePaymentDueAtMs_('not a date', 24, ''), 0);
});
t.test('missing since falls back to created_at', () => {
  assert.strictEqual(be.computePaymentDueAtMs_(created, 1.5, ''), createdMs + 1.5 * H);
});
t.test('getUnpaidHoldHours_ defaults to 24, keeps 0 as off, rejects junk', () => {
  assert.strictEqual(be.getUnpaidHoldHours_({}), 24);
  assert.strictEqual(be.getUnpaidHoldHours_(null), 24);
  assert.strictEqual(be.getUnpaidHoldHours_({ unpaid_hold_hours: 0 }), 0);
  assert.strictEqual(be.getUnpaidHoldHours_({ unpaid_hold_hours: '48' }), 48);
  assert.strictEqual(be.getUnpaidHoldHours_({ unpaid_hold_hours: -5 }), 24);
  assert.strictEqual(be.getUnpaidHoldHours_({ unpaid_hold_hours: 'abc' }), 24);
});
t.test('auto-cancel is detected only from the latest history entry', () => {
  assert.strictEqual(be._isAutoCancelledOrder_({ status: 'cancelled', status_history: [{ status: 'unpaid' }, { status: 'cancelled', auto: true }] }), true);
  assert.strictEqual(be._isAutoCancelledOrder_({ status: 'cancelled', status_history: [{ status: 'cancelled' }] }), false);
  assert.strictEqual(be._isAutoCancelledOrder_({ status: 'unpaid', status_history: [{ status: 'cancelled', auto: true }] }), false);
});

t.section('slip upload cap');
t.test('counts new-style and legacy slip-upload history entries only', () => {
  const hist = [
    { status: 'unpaid' },
    { status: 'paid', note: 'ลูกค้าอัปโหลดสลิปชำระเงิน' },
    { status: 'paid', note: 'ลูกค้าอัปโหลดสลิปชำระเงิน', kind: 'slip_upload' },
    { status: 'paid', note: 'admin set paid' },
  ];
  assert.strictEqual(be._countSlipUploads_(hist), 2);
  assert.strictEqual(be._countSlipUploads_(null), 0);
});

t.done();
