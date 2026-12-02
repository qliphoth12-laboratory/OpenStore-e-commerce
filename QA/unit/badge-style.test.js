'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { extractFunctionSource } = require('./lib/extractFns');
const { createRunner } = require('./lib/runner');

const root = path.join(__dirname, '..', '..', 'System');
const shared = fs.readFileSync(path.join(root, 'Frontend', 'storefront-layouts.html'), 'utf8');
const index = fs.readFileSync(path.join(root, 'Frontend', 'index.html'), 'utf8');
const edit = fs.readFileSync(path.join(root, 'Frontend', 'edit-store.html'), 'utf8');
const code = fs.readFileSync(path.join(root, 'Backend', 'code.gs'), 'utf8');
const ids = ['current', 'diecut', 'offset', 'slant', 'ribbon', 'burst', 'ticket', 'tab', 'capsule', 'frame', 'quiet', 'gallery-burst', 'comic', 'heart', 'hang', 'stamp', 'rosette', 'blob', 'star'];
const script = /<script id="sf-layouts-js">([\s\S]*?)<\/script>/.exec(shared)[1];
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(/var SF_BADGE_STYLES = \[[^;]+;/.exec(script)[0] + '\nvar sfSaleSvgUid = 0;\n' +
  ['normalizeTagStyle', 'normalizeSaleBadgeStyle', 'renderGallerySaleSvg'].map(n => extractFunctionSource(script, n)).join('\n') + '\n' +
  ['normalizeTagStyle_', 'normalizeSaleBadgeStyle_'].map(n => extractFunctionSource(code, n)).join('\n') + '\n' +
  'this.clientTag=normalizeTagStyle;this.clientSale=normalizeSaleBadgeStyle;this.serverTag=normalizeTagStyle_;this.serverSale=normalizeSaleBadgeStyle_;', sandbox);

const t = createRunner('Badge styles');
t.test('client and server normalizers agree for all styles and junk', () => {
  [...ids, ' DIECUT ', '???', '', null, undefined, 4, '<?= tagStyle ?>'].forEach(v => {
    const expected = ids.includes(String(v)) ? v : String(v).trim().toLowerCase() === 'diecut' ? 'diecut' : 'current';
    for (const fn of ['clientTag', 'clientSale', 'serverTag', 'serverSale']) assert.strictEqual(sandbox[fn](v), expected, fn + ': ' + v);
  });
});
t.test('all three config defaults use current', () => {
  [[code, 'function getDefaultSiteConfig_'], [index, 'const DEFAULT_CONFIG'], [edit, 'DEFAULT_CONFIG']].forEach(([s, marker]) => {
    const block = s.slice(s.indexOf(marker), s.indexOf('bg: "#ffffff"', s.indexOf(marker)));
    assert.match(block, /tagStyle:\s*"current"/);
    assert.match(block, /saleBadgeStyle:\s*"current"/);
  });
});
t.test('each gallery sale style renders a filled SVG shape with theme colors and visible text layer', () => {
  ids.slice(11).forEach(id => {
    const svg = sandbox.renderGallerySaleSvg(id);
    assert.match(svg, /<svg viewBox="0 0 100 100"/);
    assert.match(svg, /ps-burst/);
    assert.match(shared, /\.ps-burst \{ fill:var\(--promo-badge-bg\)/);
  });
  assert.strictEqual(sandbox.renderGallerySaleSvg('current'), '');
  assert.ok(index.includes('${svg}') && edit.includes('${svg}'), 'both storefronts keep the text alongside the shape');
  assert.ok(shared.includes('.promo-sticker .ps-text { z-index:1; }'));
});
t.test('every added style has separate tag and sale CSS; current keeps the original CSS', () => {
  ids.slice(1).forEach(id => {
    assert.ok(shared.includes(`.badge-style-scope[data-tag-style="${id}"] .product-card) .sticker-tag`), id + ' tag');
    assert.ok(shared.includes(`.badge-style-scope[data-sale-style="${id}"] .product-card) .promo-sticker`), id + ' sale');
    assert.ok(edit.includes(`['${id}',`), id + ' picker choice');
  });
  assert.match(index, /\.product-card:hover \.sticker-tag \{ transform: rotate\(-2deg\) translateY\(-2px\); \}/);
  assert.match(index, /\.product-card:hover \.promo-sticker \{ transform: rotate\(-6deg\) scale\(1\.1\); \}/);
  assert.ok(!/data-(?:tag|sale)-style\]:not/.test(shared), 'raw template must not match custom shape CSS');
  assert.ok(!/html\[data-(?:tag|sale)-style\] \.product-card/.test(shared), 'raw template must not activate motion');
  const css = shared.slice(shared.indexOf('  /* Non-current styles reset'), shared.indexOf('</style>'));
  assert.ok(Buffer.byteLength(css) < 20000, 'badge CSS should stay below 20 KiB');
  assert.ok(!/drop-shadow|infinite|opacity:\s*0(?:[;}])/.test(css), 'no added filter, infinite, or invisible animation');
  assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.match(css, /:focus-within \.sticker-tag/);
  assert.match(css, /data-tag-motion="on"[\s\S]*?animation:none/);
  assert.match(css, /data-sale-motion="on"[\s\S]*?animation:none/);
  assert.match(css, /:is\(html:is\(\[data-sale-style="diecut"\][^\n]+\.badge-style-scope:is\(\[data-sale-style="diecut"\][^\n]+\) \.promo-sticker \{ background:var\(--promo-badge-bg\)/);
  assert.ok(!/data-(?:tag|sale)-style="frame"[^\n]*animation:/.test(css), 'frame must have reversible motion without animation');
});
t.test('template, applyTheme, editor mappings and basic pickers are wired independently', () => {
  for (const [attr, key] of [['tag-style', 'tagStyle'], ['sale-style', 'saleBadgeStyle']]) {
    assert.ok(index.includes(`data-${attr}="<?= ${key} ?>"`));
  }
  for (const [key, fn] of [['tagStyle', 'normalizeTagStyle'], ['saleBadgeStyle', 'normalizeSaleBadgeStyle']]) {
    assert.match(code, new RegExp(`t\\.${key}\\s*=\\s*${fn}_\\(`));
    for (const s of [index, edit]) assert.ok(extractFunctionSource(s, 'applyTheme').includes(`setAttribute('data-${key === 'tagStyle' ? 'tag-style' : 'sale-style'}', ${fn}(`));
    assert.ok(edit.includes(`path: 'theme.${key}', default: 'current'`));
    // normalizer call may be guarded (typeof fn === 'function' ? fn : fallback)(...) in case the include is missing
    const read = extractFunctionSource(edit, 'readFormIntoShop');
    assert.ok(new RegExp(`SHOP\\.theme\\.${key} = [^;]*\\b${fn}\\b`).test(read), `readFormIntoShop writes theme.${key} through ${fn}`);
  }
  const manifest = JSON.parse(/<script type="application\/json" id="inspectorManifest">([\s\S]*?)<\/script>/.exec(edit)[1]);
  for (const key of ['tagStyle', 'saleBadgeStyle']) {
    const field = manifest.find(f => f.path === 'theme.' + key);
    assert.deepStrictEqual([field.group, field.type, field.basic], ['badges', 'badge-style', true]);
  }
  for (const key of ['badgeBg', 'badgeText']) {
    const field = manifest.find(f => f.path === 'theme.promoCard.' + key);
    assert.deepStrictEqual([field.group, field.type, field.basic], ['badges', 'color', true]);
    assert.ok(index.includes(`pc.${key}`));
    assert.ok(edit.includes(`pc.${key}`));
  }
  assert.ok(edit.includes('className=\'badge-style-grid\''));
  assert.ok(edit.includes("mini.className='badge-mini product-card'"));
  assert.ok(edit.includes("b.className='badge-choice badge-style-scope'"));
  assert.ok(index.includes('renderGallerySaleSvg(normalizeSaleBadgeStyle(styleOverride || SHOP.theme?.saleBadgeStyle))'));
  assert.ok(edit.includes('renderGallerySaleSvg(normalizeSaleBadgeStyle(styleOverride || SHOP.theme?.saleBadgeStyle))'));
  assert.match(edit, /badge-style-grid \{[^}]*repeat\(2,minmax\(0,1fr\)\)/);
  assert.ok(edit.includes('scheduleSettingsLivePreview'));
});
t.test('shared include contains no GAS scriptlet', () => assert.ok(!/<\?/.test(shared)));
t.done();
