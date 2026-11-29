'use strict';
// Loads the JS mirror of the variant pricing/SKU resolver from every page that
// carries one, so tests can assert each copy agrees with code.gs.
const path = require('path');
const { loadFunctionsFromHtml } = require('./extractFns');

const FRONTEND = path.join(__dirname, '..', '..', '..', 'System', 'Frontend');

const RESOLVER_FUNCTIONS = [
  '_buildVariantKey',
  '_variantGroupPriceMode',
  '_variantHasValue',
  '_variantFindOption',
  '_variantSkuMap',
  '_variantStockNumber',
  'enumerateVariantSelections',
  'computeVariantUnitPrice',
  'resolveVariantSku',
  'deriveVariantMinPrice'
];

// Storefront-only helpers built on the resolver (index.html + edit-store.html).
const STOREFRONT_FUNCTIONS = RESOLVER_FUNCTIONS.concat([
  'normalizeVariant',
  'calcVariantPrice',
  'getSelectedVariantWeight',
  '_getEffectiveStock',
  '_isProductOutOfStock',
  '_variantOptionState',
  '_firstAvailableVariantSelection',
  '_variantOptionPriceLabel'
]);

const PAGES = {
  'index.html': STOREFRONT_FUNCTIONS,
  'edit-store.html': STOREFRONT_FUNCTIONS,
  'product.html': RESOLVER_FUNCTIONS,
  'promotion.html': RESOLVER_FUNCTIONS
};

function loadResolverPages() {
  return Object.keys(PAGES).map((name) => ({
    name,
    ctx: loadFunctionsFromHtml(path.join(FRONTEND, name), PAGES[name])
  }));
}

function loadStorefrontPages() {
  return ['index.html', 'edit-store.html'].map((name) => ({
    name,
    ctx: loadFunctionsFromHtml(path.join(FRONTEND, name), STOREFRONT_FUNCTIONS)
  }));
}

module.exports = { loadResolverPages, loadStorefrontPages, RESOLVER_FUNCTIONS, STOREFRONT_FUNCTIONS };
