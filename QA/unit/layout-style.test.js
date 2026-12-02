'use strict';
// Store layout style (theme.layoutStyle): the shared System/Frontend/storefront-layouts.html
// is included by index.html and edit-store.html; code.gs mirrors the normalizer server-side.
// Run: node layout-style.test.js   (or `npm test` from this folder)

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { extractFunctionSource } = require('./lib/extractFns');
const { createRunner, eq } = require('./lib/runner');

const ROOT = path.join(__dirname, '..', '..', 'System');
const LAYOUTS = path.join(ROOT, 'Frontend', 'storefront-layouts.html');
const INDEX = path.join(ROOT, 'Frontend', 'index.html');
const EDIT = path.join(ROOT, 'Frontend', 'edit-store.html');
const CODE = path.join(ROOT, 'Backend', 'code.gs');

const layoutsText = fs.readFileSync(LAYOUTS, 'utf8');
const indexText = fs.readFileSync(INDEX, 'utf8');
const editText = fs.readFileSync(EDIT, 'utf8');
const codeText = fs.readFileSync(CODE, 'utf8');

// Pure part of the shared script: constants + normalizer + meta + presets (no DOM).
function loadShared() {
  const script = /<script id="sf-layouts-js">([\s\S]*?)<\/script>/.exec(layoutsText)[1];
  const consts = ['SF_LAYOUT_STYLES', 'SF_LAYOUT_PRESET_KEYS'].map(function (name) {
    const m = new RegExp('var\\s+' + name + '\\s*=\\s*\\[[\\s\\S]*?\\];').exec(script);
    if (!m) throw new Error('missing ' + name);
    return m[0];
  });
  const fns = ['normalizeLayoutStyle', 'getLayoutMeta', 'getLayoutPreset'].map(function (n) { return extractFunctionSource(script, n); });
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(consts.concat(fns).join('\n') +
    '\nthis.normalizeLayoutStyle = normalizeLayoutStyle; this.getLayoutMeta = getLayoutMeta; this.getLayoutPreset = getLayoutPreset; this.KEYS = SF_LAYOUT_PRESET_KEYS;', sandbox);
  return sandbox;
}

function loadServerNormalizer() {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(extractFunctionSource(codeText, 'normalizeLayoutStyle_') + '\nthis.fn = normalizeLayoutStyle_;', sandbox);
  return sandbox.fn;
}

// `theme: { ... }` block of a default config (brace matched from the first match).
function themeBlock(text, marker) {
  const at = text.indexOf(marker);
  if (at < 0) throw new Error('marker not found: ' + marker);
  const start = text.indexOf('theme: {', at);
  let depth = 0;
  for (let i = text.indexOf('{', start); i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error('unbalanced theme block');
}

const shared = loadShared();
const serverNorm = loadServerNormalizer();
const t = createRunner('Store layout style (theme.layoutStyle)');

t.section('normalizer');
const CASES = [
  ['classic', 'classic'], ['cinematic', 'cinematic'], ['gallery', 'gallery'], ['night', 'night'],
  [' Night-Street ', 'night'], ['NIGHTSTREET', 'night'], ['night_street', 'night'],
  ['', 'classic'], [null, 'classic'], [undefined, 'classic'], ['<?= layoutStyle ?>', 'classic'], ['unknown', 'classic'], [42, 'classic']
];
t.test('maps known values, aliases and junk', function () {
  CASES.forEach(function (c) { assert.strictEqual(shared.normalizeLayoutStyle(c[0]), c[1], JSON.stringify(c[0])); });
});
t.test('server normalizeLayoutStyle_ (code.gs) matches the client', function () {
  CASES.forEach(function (c) { assert.strictEqual(serverNorm(c[0]), shared.normalizeLayoutStyle(c[0]), JSON.stringify(c[0])); });
});
t.test('meta lists exactly the 4 styles with Thai descriptions', function () {
  eq(shared.getLayoutMeta().map(function (m) { return m.id; }), ['classic', 'cinematic', 'gallery', 'night']);
  shared.getLayoutMeta().forEach(function (m) { assert.ok(m.name && /[฀-๿]/.test(m.desc), m.id); });
});

t.section('presets');
const HEX = /^#[0-9a-f]{6}$/i;
const editMappedTheme = new Set((editText.match(/path: 'theme\.[A-Za-z.]+'/g) || []).map(function (s) { return s.slice(13, -1); }));
// keys the preset writes straight to SHOP.theme (no form field) or via a special field
const NO_FIELD = new Set(['text', 'cardBorderW', 'footerBorder']);
['cinematic', 'gallery', 'night'].forEach(function (style) {
  t.test(style + ': has every preset key, colours are #rrggbb, opacities within 0..1', function () {
    const p = shared.getLayoutPreset(style, {});
    shared.KEYS.forEach(function (k) {
      const parts = k.split('.');
      const v = parts.length === 2 ? (p[parts[0]] || {})[parts[1]] : p[k];
      assert.notStrictEqual(v, undefined, style + ' missing ' + k);
      if (/Opacity$/.test(k)) assert.ok(v >= 0 && v <= 1, style + ' ' + k + '=' + v);
      else if (/BorderW$/.test(k)) assert.ok(Number.isFinite(v) && v >= 0, style + ' ' + k);
      else if (k !== 'headerBg' && k !== 'bannerMask') assert.ok(HEX.test(v), style + ' ' + k + '=' + v);
    });
  });
});
t.test('every preset key can be set from edit-store (form mapping or documented direct write)', function () {
  shared.KEYS.forEach(function (k) { assert.ok(editMappedTheme.has(k) || NO_FIELD.has(k), 'no edit-store field for theme.' + k); });
});
t.test('classic preset = shop defaults for the same keys', function () {
  const p = shared.getLayoutPreset('classic', { ctaBg: '#123456', cardTitle: '#abcdef', promoCard: { saleColor: '#010203' }, unrelated: 1 });
  eq(p, { ctaBg: '#123456', cardTitle: '#abcdef', promoCard: { saleColor: '#010203' } });
});
t.test('preset is a fresh copy (mutating it does not leak)', function () {
  const a = shared.getLayoutPreset('night', {});
  a.bg = '#000000'; a.promoCard.badgeBg = '#000000';
  const b = shared.getLayoutPreset('night', {});
  assert.notStrictEqual(b.bg, '#000000'); assert.notStrictEqual(b.promoCard.badgeBg, '#000000');
});

t.section('wiring');
t.test('index.html and edit-store.html include the shared file and do not redefine it', function () {
  [indexText, editText].forEach(function (text, i) {
    assert.ok(/<\?!=\s*include_\('storefront-layouts'\)\s*\?>/.test(text), ['index', 'edit-store'][i] + ' missing include');
    assert.ok(!/function\s+normalizeLayoutStyle\s*\(/.test(text), ['index', 'edit-store'][i] + ' redefines normalizeLayoutStyle');
  });
});
t.test('defaults: layoutStyle "classic" + bannerCropBottom false in all 3 default configs', function () {
  [[codeText, 'function getDefaultSiteConfig_'], [indexText, 'const DEFAULT_CONFIG'], [editText, 'DEFAULT_CONFIG']].forEach(function (pair) {
    const block = themeBlock(pair[0], pair[1]);
    assert.ok(/layoutStyle:\s*"classic"/.test(block), pair[1] + ' layoutStyle');
    assert.ok(/bannerCropBottom:\s*false/.test(block), pair[1] + ' bannerCropBottom');
  });
});
t.test('index applies the style from applyTheme and server sets data-layout on <html>', function () {
  assert.ok(/applyLayoutStyle\(getEffectiveLayoutStyle\(SHOP\)/.test(extractFunctionSource(indexText, 'applyTheme')));
  assert.ok(/<html[^>]*data-layout="<\?= layoutStyle \?>"/.test(indexText));
  assert.ok(/t\.layoutStyle\s*=\s*normalizeLayoutStyle_\(/.test(codeText));
});
t.test('edit-store applies the selected layout and has every profile slot', function () {
  assert.ok(/applyLayoutStyle\(getEffectiveLayoutStyle\(SHOP\),\s*SHOP\.theme\s*\|\|\s*\{\}\)/.test(extractFunctionSource(editText, 'applyTheme')));
  ['sfAbout', 'sfAboutBar', 'sfHeroProfile'].forEach(function (id) {
    assert.ok(editText.includes('id="' + id + '"'), 'edit-store missing #' + id);
  });
});
t.test('switching all styles moves the same profile and classic restores its home', function () {
  const script = /<script id="sf-layouts-js">([\s\S]*?)<\/script>/.exec(layoutsText)[1];
  function node() {
    return {
      children: [], parentNode: null,
      appendChild(child) { if (child.parentNode) child.parentNode.removeChild(child); this.children.push(child); child.parentNode = this; return child; },
      removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; },
      insertBefore(child, next) { if (child.parentNode) child.parentNode.removeChild(child); const at = next ? this.children.indexOf(next) : -1; this.children.splice(at < 0 ? this.children.length : at, 0, child); child.parentNode = this; return child; },
      get nextSibling() { if (!this.parentNode) return null; return this.parentNode.children[this.parentNode.children.indexOf(this) + 1] || null; },
      querySelector(selector) { return selector === '.sf-container' ? this.container || null : null; }
    };
  }
  const home = node(), aside = node(), about = node(), bar = node(), hero = node();
  about.container = node(); bar.container = node();
  about.appendChild(about.container); bar.appendChild(bar.container); home.appendChild(aside);
  const attrs = {};
  const sandbox = {
    SF_LAYOUT_STYLES: ['classic', 'cinematic', 'gallery', 'night'],
    document: {
      documentElement: { setAttribute(k, v) { attrs[k] = v; } },
      querySelector(selector) { return selector === 'aside.profile-sidebar' ? aside : null; },
      getElementById(id) { return { sfAbout: about, sfAboutBar: bar, sfHeroProfile: hero }[id] || null; },
      createComment() { return node(); }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext('var _sfl = { cur: null, ph: null };\n' +
    ['normalizeLayoutStyle', '_sflSlot', '_sflPlaceProfile', 'applyLayoutStyle'].map(n => extractFunctionSource(script, n)).join('\n') +
    '\nfunction _sflObserve() {} function _sflLoadSerif() {} function _sflAnnounce() {}' +
    '\nthis.apply = applyLayoutStyle; this.state = _sfl;', sandbox);
  [['cinematic', about.container], ['gallery', bar.container], ['night', hero], ['classic', home]].forEach(function (pair) {
    sandbox.apply(pair[0], { bannerCropBottom: true });
    assert.strictEqual(aside.parentNode, pair[1], pair[0]);
    assert.strictEqual(attrs['data-layout'], pair[0]);
    assert.strictEqual(attrs['data-banner-crop'], '1');
  });
  assert.strictEqual(home.children[1], aside, 'profile returns after its original placeholder');
});
t.test('?layout= test override reaches the GAS iframe through doGet (data-layout-override)', function () {
  assert.ok(/t\.layoutOverride\s*=/.test(codeText), 'doGet sets layoutOverride');
  assert.ok(/data-layout-override="<\?= layoutOverride \?>"/.test(indexText), 'index renders data-layout-override');
  assert.ok(/data-layout-override/.test(extractFunctionSource(layoutsText, 'getEffectiveLayoutStyle')), 'client reads it');
});
t.test('edit-store reads/writes theme.layoutStyle and theme.bannerCropBottom', function () {
  assert.ok(/elem: 'inLayoutStyle', path: 'theme\.layoutStyle'/.test(editText));
  assert.ok(/elem: 'inBannerCropBottom', path: 'theme\.bannerCropBottom'/.test(editText));
  const read = extractFunctionSource(editText, 'readFormIntoShop');
  assert.ok(/SHOP\.theme\.layoutStyle\s*=/.test(read) && /SHOP\.theme\.bannerCropBottom\s*=/.test(read));
});
t.test('GAS scriptlets: shared include has none; every <?= ?>/<?!= ?> in index/edit-store is a valid expression', function () {
  // GAS evaluates scriptlets even inside HTML/JS comments — one bad tag 404s the whole page.
  assert.ok(!/<\?/.test(layoutsText), 'storefront-layouts.html is served via createHtmlOutputFromFile: no scriptlet tags');
  [['index', indexText], ['edit-store', editText]].forEach(function (pair) {
    const re = /<\?(!?=)?([\s\S]*?)\?>/g;
    let m;
    while ((m = re.exec(pair[1]))) {
      assert.ok(m[1], pair[0] + ': statement scriptlet not expected: ' + m[0]);
      try { new Function('return (' + m[2] + ');'); } catch (e) { assert.fail(pair[0] + ': invalid scriptlet ' + m[0]); }
    }
  });
});
t.test('classic hides the header brand (shop name + logo live in the profile box)', function () {
  assert.ok(/html\[data-layout="classic"\] \.sf-nav-brand \{ display: none; \}/.test(layoutsText));
});
t.test('layout CSS never relies on :not([data-layout]) (raw template value must fall back to classic)', function () {
  const css = /<style id="sf-layouts">([\s\S]*?)<\/style>/.exec(layoutsText)[1];
  assert.ok(!/:not\(\[data-layout/.test(css));
});

t.done();
