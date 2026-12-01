'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
const { createRunner } = require('./lib/runner');
const { extractFunctionSource } = require('./lib/extractFns');

const frontend = path.join(__dirname, '..', '..', 'System', 'Frontend');
const edit = fs.readFileSync(path.join(frontend, 'edit-store.html'), 'utf8');
const index = fs.readFileSync(path.join(frontend, 'index.html'), 'utf8');
const layouts = fs.readFileSync(path.join(frontend, 'storefront-layouts.html'), 'utf8');
const t = createRunner('Settings inspector');

t.test('every FORM_FIELD_MAPPINGS input keeps its original id', () => {
  const block = edit.slice(edit.indexOf('const FORM_FIELD_MAPPINGS = ['), edit.indexOf('FORM_FIELD_MAPPINGS.forEach', edit.indexOf('const FORM_FIELD_MAPPINGS = [')));
  const ids = [...block.matchAll(/elem: '([^']+)'/g)].map(m => m[1]);
  assert.ok(ids.length >= 180, 'mapping list should remain complete');
  ids.forEach(id => assert.ok(edit.includes('id="' + id + '"'), 'missing input #' + id));
  const manifest = JSON.parse(/<script type="application\/json" id="inspectorManifest">([\s\S]*?)<\/script>/.exec(edit)[1]);
  assert.strictEqual(manifest.length, 223, 'approved mockup checklist plus badge style pickers');
  const paths = [...block.matchAll(/path: '([^']+)'/g)].map(m => m[1]);
  paths.forEach(p => assert.ok(manifest.some(f => f.path === p), 'missing inspector path ' + p));
});

t.test('basic images use the existing upload controls', () => {
  const manifest = JSON.parse(/<script type="application\/json" id="inspectorManifest">([\s\S]*?)<\/script>/.exec(edit)[1]);
  const images = ['logoImage', 'bannerImage', 'theme.bgImage', 'status_img_preparing', 'status_img_shipping', 'status_img_delivered'];
  images.forEach(path => {
    const field = manifest.find(f => f.path === path);
    assert.ok(field, 'missing image ' + path);
    assert.strictEqual(field.type, 'image');
    assert.strictEqual(field.basic, true);
  });
  ['btnUploadLogo', 'btnUploadBanner', 'btnUploadBg', 'btnUploadMascotPreparing', 'btnUploadMascotShipping', 'btnUploadMascotDelivered']
    .forEach(id => assert.ok(edit.includes('id="' + id + '"'), 'missing upload control ' + id));
  assert.ok(edit.includes("document.getElementById(uploadId)?.click()"), 'inspector must use existing upload controls');
  assert.ok(edit.includes("function makeImageField(f,wrap,source)"));
});

t.test('stickers have their own rail section and wide editor', () => {
  const manifest = JSON.parse(/<script type="application\/json" id="inspectorManifest">([\s\S]*?)<\/script>/.exec(edit)[1]);
  assert.strictEqual(manifest.find(f => f.path === 'floatingOverlays').group, 'stickers');
  assert.match(edit, /data-tab="bs-tab-stickers"[^>]*>[\s\S]*?bi-stickies[\s\S]*?สติกเกอร์/);
  const banner = edit.slice(edit.indexOf('id="tabBanner"'), edit.indexOf('id="tabStickers"'));
  assert.ok(!banner.includes('id="overlayList"'), 'sticker editor must leave banner tab');
  const stickers = edit.slice(edit.indexOf('id="tabStickers"'), edit.indexOf('id="tabMascot"'));
  assert.ok(stickers.includes('id="overlayList"') && stickers.includes('id="btnAddOverlay"'));
  assert.ok(edit.includes("setWorkspace(tab==='mascot'||tab==='stickers'?tab:'')"));
  assert.ok(edit.includes('workspaceBody.append(editor)'));
  assert.ok(edit.includes('movedParent.insertBefore(movedEditor, movedNext)'));
  const toggle = edit.slice(edit.indexOf('function setWorkspace(kind)'), edit.indexOf("document.getElementById('inspectorFullscreen').onclick"));
  assert.ok(!/\.src\s*=|\.srcdoc\s*=/.test(toggle), 'workspace toggle must not reload the iframe');
  assert.ok(edit.includes('.settings-main #inspectorLegacy .row > [class*="col-"]'), 'narrow legacy editor needs one column');
});

t.test('preview picking is installed only inside PREVIEW_MODE', () => {
  const start = index.indexOf('if (PREVIEW_MODE) {');
  const end = index.indexOf('/* ========== INITIALIZATION', start);
  assert.ok(start > 0 && end > start);
  const previewBlock = index.slice(start, end);
  assert.ok(previewBlock.includes("document.addEventListener('click'"));
  assert.ok(previewBlock.includes("{ type:'PREVIEW_PICK'"));
  assert.ok(previewBlock.includes('ev.preventDefault(); ev.stopImmediatePropagation()'));
  assert.ok(previewBlock.includes("}, true);"), 'capture-phase handler');
  assert.strictEqual(index.slice(0, start).includes('PREVIEW_PICK'), false);
  assert.strictEqual(index.slice(end).includes('PREVIEW_PICK'), false);
  // GAS nests each web app 2 iframes deep: the bridge must not rely on window.parent / iframe.contentWindow identity
  assert.ok(previewBlock.includes('_postToEditor(') && previewBlock.includes('_fromEditor(ev)'), 'index posts to / accepts from ancestors');
  assert.ok(!/window\.parent\.postMessage/.test(previewBlock), 'no direct window.parent.postMessage in preview bridge');
  assert.ok(/_isFromPreview\(ev\.source\)/.test(edit), 'edit-store accepts messages from inside its preview iframe');
  assert.ok(!/ev\.source !== _previewIframe\.contentWindow/.test(edit), 'old GAS-incompatible source check is gone');
  // GAS hides ?preview=1 from the page → doGet must pass it on <html data-preview>
  assert.ok(/data-preview="<\?= previewMode \?>"/.test(index), 'index renders data-preview');
});

t.test('new scripts parse and GAS scriptlets remain valid', () => {
  const inspector = /<script>\s*\(function \(\) \{\s*'use strict';([\s\S]*?)<\/script>/.exec(edit);
  assert.ok(inspector);
  new vm.Script(inspector[0].replace(/^<script>/, '').replace(/<\/script>$/, ''));
  assert.ok(!/<\?/.test(layouts));
  for (const source of [index, edit]) {
    for (const m of source.matchAll(/<\?(!?=)?([\s\S]*?)\?>/g)) {
      assert.ok(m[1], 'statement scriptlet');
      new Function('return (' + m[2] + ');');
    }
  }
});

t.test('color opacity pairs and percentages stay valid for every inspector group', () => {
  const manifest = JSON.parse(/<script type="application\/json" id="inspectorManifest">([\s\S]*?)<\/script>/.exec(edit)[1]);
  const byPath = new Map(manifest.map(f => [f.path, f]));
  const context = vm.createContext({ byPath, fieldSource: () => ({ value: '' }) });
  new vm.Script(['opacityFor', 'inspectorOpacityPercent'].map(name => extractFunctionSource(edit, name)).join('\n')).runInContext(context);
  const colors = manifest.filter(f => f.type === 'color');
  for (const field of colors) {
    const opacity = context.opacityFor(field);
    if (opacity) {
      assert.notStrictEqual(opacity.path, field.path, field.path + ' paired with itself');
      assert.strictEqual(opacity.type, 'number', field.path + ' paired with a non-number');
      assert.strictEqual(opacity.group, field.group, field.path + ' paired across groups');
    }
  }
  for (const path of ['theme.cardTitle', 'theme.sidebarNameColor', 'theme.detail.border', 'theme.footerBg', 'theme.footerText']) {
    assert.strictEqual(context.opacityFor(byPath.get(path)), undefined, path + ' has no paired opacity');
  }
  assert.strictEqual(context.opacityFor(byPath.get('theme.cardBg')).path, 'theme.cardOpacity');
  assert.strictEqual(context.opacityFor(byPath.get('theme.sidebarBg')).path, 'theme.sidebarOpacity');
  assert.strictEqual(context.opacityFor(byPath.get('theme.detail.bg')).path, 'theme.detail.bgOpacity');
  for (const value of [undefined, null, '', ' ', 'NaN', '#F7E8CF', Infinity, 0, '0.85', 1]) {
    for (const fallback of [undefined, null, '', '0.6', 0, 1, 'NaN']) {
      const percent = context.inspectorOpacityPercent(value, fallback);
      assert.ok(Number.isInteger(percent) && percent >= 0 && percent <= 100, `invalid percent for ${String(value)} / ${String(fallback)}`);
      assert.ok(!String(percent).includes('NaN'));
    }
  }
  assert.strictEqual(context.inspectorOpacityPercent('', 0.6), 60, 'empty input uses configured default');
  assert.strictEqual(context.inspectorOpacityPercent(0, 0.6), 0, 'zero is a valid opacity');
  assert.ok(edit.includes("pct.textContent=inspectorOpacityPercent(fieldSource(op).value,inspectorOpacityDefault(op))+'%'"));
  assert.ok(edit.includes("range.value=inspectorOpacityPercent(fieldSource(op).value,inspectorOpacityDefault(op))"));
});

t.test('every color row renders without invalid text or an unpaired opacity slider', () => {
  const manifest = JSON.parse(/<script type="application\/json" id="inspectorManifest">([\s\S]*?)<\/script>/.exec(edit)[1]);
  const byPath = new Map(manifest.map(f => [f.path, f]));
  const sources = new Map(manifest.map(f => [f.path, { value: f.type === 'color' ? '#F7E8CF' : '' }]));
  const mapping = new Map(manifest.filter(f => /[Oo]pacity$/.test(f.path)).map(f => [f.path, { default: 0.75 }]));
  const createElement = tag => ({
    tagName: tag.toUpperCase(), children: [], dataset: {}, style: { setProperty() {} },
    append(...nodes) { this.children.push(...nodes); }, setAttribute() {}
  });
  const context = vm.createContext({
    byPath, mapping, DEFAULT_CONFIG: {}, fieldSource: f => sources.get(f.path),
    document: { createElement }, showLegacy() {}, write() {}
  });
  new vm.Script(['opacityFor', 'inspectorOpacityPercent', 'inspectorOpacityDefault', 'makeField']
    .map(name => extractFunctionSource(edit, name)).join('\n')).runInContext(context);
  const allNodes = node => [node, ...node.children.flatMap(allNodes)];
  for (const field of manifest.filter(f => f.type === 'color')) {
    for (const value of ['', '0.2']) {
      const pair = context.opacityFor(field);
      if (pair) sources.get(pair.path).value = value;
      const nodes = allNodes(context.makeField(field));
      const text = nodes.map(node => node.textContent).filter(s => typeof s === 'string').join(' ');
      assert.ok(!/NaN|undefined|null/.test(text), field.path + ': ' + text);
      const percentages = nodes.filter(node => node.tagName === 'SMALL');
      const sliders = nodes.filter(node => node.type === 'range');
      assert.strictEqual(percentages.length, pair ? 1 : 0, field.path + ' percent count');
      assert.strictEqual(sliders.length, pair ? 1 : 0, field.path + ' slider count');
      if (pair) assert.strictEqual(percentages[0].textContent, value ? '20%' : '75%', field.path + ' effective opacity');
    }
  }
});

t.done();
