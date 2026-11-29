'use strict';
// Loads named top-level functions (plus simple numeric `var NAME = 123;`
// constants and object-literal vars) from System/Backend/code.gs into a fresh vm
// sandbox. Only pure functions are extracted; GAS services are never touched.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { extractFunctionSource } = require('./extractFns');

const BACKEND = path.join(__dirname, '..', '..', '..', 'System', 'Backend', 'code.gs');

function extractNumericVar(text, name) {
  const m = new RegExp('var\\s+' + name + '\\s*=\\s*(-?\\d+(?:\\.\\d+)?)\\s*;').exec(text);
  if (!m) throw new Error('loadBackend: numeric var "' + name + '" not found in code.gs');
  return Number(m[1]);
}

// `var NAME = { ... };` — brace-matched like extractFunctionSource.
function extractObjectVarSource(text, name) {
  const m = new RegExp('var\\s+' + name + '\\s*=\\s*\\{').exec(text);
  if (!m) throw new Error('loadBackend: object var "' + name + '" not found in code.gs');
  const braceStart = m.index + m[0].length - 1;
  let depth = 0;
  for (let i = braceStart; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) return text.slice(m.index, i + 1) + ';';
    }
  }
  throw new Error('loadBackend: unbalanced braces for var "' + name + '"');
}

function loadBackend(functionNames, opts) {
  const o = opts || {};
  const text = fs.readFileSync(BACKEND, 'utf8');
  const sandbox = Object.assign({}, o.globals || {});
  (o.numericVars || []).forEach((name) => { sandbox[name] = extractNumericVar(text, name); });
  const sources = (o.objectVars || []).map((name) => extractObjectVarSource(text, name))
    .concat(functionNames.map((name) => extractFunctionSource(text, name)));
  const context = vm.createContext(sandbox);
  new vm.Script(sources.join('\n\n'), { filename: BACKEND + ' (extracted)' }).runInContext(context);
  return context;
}

// Every function the variant pricing/stock/validation core needs.
const VARIANT_CORE_FUNCTIONS = [
  'buildVariantKey_',
  '_isPlainObject_',
  '_normStockValue_',
  'variantGroupPriceMode_',
  '_variantHasValue_',
  '_variantFindOption_',
  '_variantSkuMap_',
  '_variantStockNumber_',
  'enumerateVariantSelections_',
  'countVariantCombos_',
  'computeVariantUnitPrice_',
  'resolveVariantSku_',
  'deriveVariantProductPrice_',
  'hasVariantSetGroup_',
  'validateVariantBasePrice_',
  'sanitizeVariantGroups_',
  'sanitizeVariantGroup_',
  'sanitizeVariantSkus_',
  'deriveLegacyVariantSkus_',
  'buildVariantSkusForSave_',
  'stripVariantOptionStock_',
  '_resolveStockTarget_',
  '_stockTargetId_',
  '_getStockTargetValue_',
  '_setStockTargetValue_',
  '_parseVariantSkusCell_',
  'annotateOptionStockFromSkus_',
  'applySkuStockUpdates_',
  '_skuKeyLabel_',
  'buildStockSummarySkus_',
  'attachVariantSkuSnapshot_',
  'enumerateVariantKeys_',
  'enumerateVariantCombos_',
  '_productSortPrice_',
  'normalizePlainText_',
  'normalizeEnum_',
  'rejectHtmlTags_',
  'assertMaxLength_'
];

function loadVariantBackend(extraFunctions, globals) {
  return loadBackend(VARIANT_CORE_FUNCTIONS.concat(extraFunctions || []), {
    numericVars: ['MAX_VARIANT_COMBOS', 'PROD_COL_VARIANT_SKUS'],
    objectVars: ['VLEN'],
    globals: globals
  });
}

module.exports = { BACKEND, loadBackend, loadVariantBackend, VARIANT_CORE_FUNCTIONS };
