'use strict';
// Storefront parity: edit-store.html shows the same storefront as index.html (the live editor
// must look exactly like the public shop). index.html is the source of truth; edit-store.html
// keeps a verbatim copy of the storefront CSS, redesign scripts, storefront markup and the
// shared JS functions. Only the editor-specific functions listed in EDITOR_ONLY may differ.
// Run: node storefront-parity.test.js   (or `npm test` from this folder)

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { createRunner } = require('./lib/runner');

const FRONT = path.join(__dirname, '..', '..', 'System', 'Frontend');
const lf = (s) => s.replace(/\r\n/g, '\n');
const indexText = lf(fs.readFileSync(path.join(FRONT, 'index.html'), 'utf8'));
const editText = lf(fs.readFileSync(path.join(FRONT, 'edit-store.html'), 'utf8'));

// Functions that exist in both files but intentionally differ in edit-store (with reason).
const EDITOR_ONLY = {
  getServerCfgSync: 'editor reads its own server-cfg/preview payload',
  loadConfig: 'editor keeps unpublished draft config',
  applyTheme: 'editor also refreshes the promo-card settings preview',
  renderHeader: 'editor sets the navbar brand directly (no brand-sync observer race in the editor)',
  _loadDriveAwareImg: 'editor shows a freshly picked non-Drive image immediately'
};

function styleBlock(text, id) {
  const m = new RegExp('<style id="' + id + '">[\\s\\S]*?</style>').exec(text);
  return m ? m[0] : null;
}

function redesignScripts(text) {
  const out = [];
  const re = /<script>\s*\/\* Redesign:[\s\S]*?<\/script>/g;
  let m;
  while ((m = re.exec(text))) out.push(m[0]);
  return out;
}

// Outer HTML of the element carrying id="<id>" (balanced on its own tag name).
function elementById(text, id) {
  const i = text.indexOf('id="' + id + '"');
  if (i < 0) return null;
  const start = text.lastIndexOf('<', i);
  const tag = /^<(\w+)/.exec(text.slice(start))[1];
  const re = new RegExp('<(/?)' + tag + '(?![\\w-])', 'g');
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(text))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return text.slice(start, text.indexOf('>', m.index) + 1);
  }
  return null;
}
const normMarkup = (s) => s.replace(/<!--[\s\S]*?-->/g, '').split('\n').map((l) => l.trim()).filter(Boolean).join('\n');

// name -> normalized source (comments/whitespace removed) for every `function name(` in the file.
function functions(text) {
  const out = {};
  const re = /(^|\n)[ \t]*(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(/g;
  let m;
  while ((m = re.exec(text))) {
    const open = text.indexOf('{', re.lastIndex);
    let depth = 0, j = open;
    for (; j < text.length; j++) {
      if (text[j] === '{') depth++;
      else if (text[j] === '}' && --depth === 0) break;
    }
    const body = text.slice(m.index, j + 1)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '').trim()).filter(Boolean).join(' ')
      .replace(/\s+/g, ' ').replace(/\s*([{}();,:])\s*/g, '$1');
    (out[m[2]] = out[m[2]] || []).push(body);
  }
  return out;
}

const t = createRunner('Storefront parity (index.html ↔ edit-store.html)');

t.section('CSS');
t.test('edit-store carries index #sf-redesign verbatim', () => {
  const a = styleBlock(indexText, 'sf-redesign');
  const b = styleBlock(editText, 'sf-redesign');
  assert.ok(a, 'index.html has no <style id="sf-redesign">');
  assert.ok(b, 'edit-store.html has no <style id="sf-redesign"> — copy it from index.html');
  assert.ok(a === b, 'edit-store <style id="sf-redesign"> differs from index.html — copy the whole block again');
});
t.test('edit-store includes the shared storefront-layouts file', () => {
  assert.ok(editText.includes("<?!= include_('storefront-layouts') ?>"));
});

t.section('Redesign scripts');
t.test('every index "Redesign:" script is copied verbatim into edit-store', () => {
  const a = redesignScripts(indexText), b = redesignScripts(editText);
  assert.ok(a.length > 0, 'index.html has no Redesign scripts');
  a.forEach((s) => assert.ok(b.includes(s), 'missing/changed in edit-store: ' + s.split('\n')[1].trim().slice(0, 80)));
  assert.strictEqual(b.length, a.length, 'edit-store has Redesign scripts that index.html does not');
});

t.section('Markup');
const bodyOf = (text) => text.slice(text.indexOf('<body>')).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
const idsInIndex = [...bodyOf(indexText).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
// "top" wraps the page: edit-store adds its back button / static layout slots and a preview gift opener.
const MARKUP_SKIP = new Set(['top']);
t.test('every storefront element in index exists in edit-store', () => {
  const missing = idsInIndex.filter((id) => !editText.includes('id="' + id + '"'));
  assert.deepStrictEqual(missing, []);
});
idsInIndex.filter((id) => !MARKUP_SKIP.has(id)).forEach((id) => {
  const a = elementById(indexText, id);
  if (!a || !/<\/\w+>$/.test(a)) return; // void elements (img/input) are covered by their parent
  t.test('#' + id + ' markup is identical', () => {
    const b = elementById(editText, id);
    assert.strictEqual(normMarkup(b || ''), normMarkup(a));
  });
});

t.section('JS functions');
const fa = functions(indexText), fb = functions(editText);
t.test('functions shared by both files are identical (except EDITOR_ONLY)', () => {
  const diff = Object.keys(fa).filter((k) => fb[k] && !EDITOR_ONLY[k] && fa[k].join() !== fb[k].join());
  assert.deepStrictEqual(diff, [], 'copy these functions from index.html into edit-store.html');
});
t.test('EDITOR_ONLY entries still exist in both files', () => {
  Object.keys(EDITOR_ONLY).forEach((k) => assert.ok(fa[k] && fb[k], k + ' no longer shared — remove it from EDITOR_ONLY'));
});

t.done();
