'use strict';
// Generic variant fixtures shared by variant-pricing / variant-validation /
// variant-stock tests. SKU keys are written out literally on purpose: they must
// equal buildVariantKey_ output (group names sorted, "Group=Label" joined by "|").

// Shoe: Size sets the price, Color adds on top. Per-combination stock/weight.
const shoeSetAdd = {
  id: 'shoe-set-add', title: 'Shoe', price: 100, stock: 0, weight_grams: 0,
  variants: [
    { name: 'Size', type: 'text', price_mode: 'set', options: [
      { label: 'S', price: 100, weight_grams: 500 },
      { label: 'M', price: 150, weight_grams: 550 },
      { label: 'L', price: 200, weight_grams: 600 }
    ] },
    { name: 'Color', type: 'text', price_mode: 'add', options: [
      { label: 'Black', price: 0 },
      { label: 'Brown', price: 20 }
    ] }
  ],
  variant_skus: {
    'Color=Black|Size=S': { stock: 3 },
    'Color=Brown|Size=S': { stock: 0 },
    'Color=Black|Size=M': { stock: 2, weight_grams: 700 },
    'Color=Brown|Size=M': { stock: 5 },
    'Color=Black|Size=L': { stock: -1 },
    'Color=Brown|Size=L': { stock: 1 }
  }
};

// Every group adds; product.price (500) is the base.
const addOnly = {
  id: 'add-only', title: 'Add only', price: 500, stock: 0, weight_grams: 250,
  variants: [
    { name: 'Color', type: 'text', price_mode: 'add', options: [
      { label: 'Black', price: 0 },
      { label: 'Brown', price: 20 }
    ] },
    { name: 'Wrap', type: 'text', price_mode: 'add', options: [
      { label: 'No', price: 0 },
      { label: 'Yes', price: 15 }
    ] }
  ],
  variant_skus: {
    'Color=Black|Wrap=No': { stock: 4 },
    'Color=Black|Wrap=Yes': { stock: 4 },
    'Color=Brown|Wrap=No': { stock: 0 },
    'Color=Brown|Wrap=Yes': { stock: 0 }
  }
};

// Brand sets the price; Size and Color both add (the "brand A 1000 / B 2000" case).
const brandSizeColor = {
  id: 'brand-size-color', title: 'Brand shoe', price: 1000, stock: 0, weight_grams: 0,
  variants: [
    { name: 'Brand', type: 'text', price_mode: 'set', options: [
      { label: 'A', price: 1000 },
      { label: 'B', price: 2000 }
    ] },
    { name: 'Size', type: 'text', price_mode: 'add', options: [
      { label: 'S', price: 0 },
      { label: 'M', price: 50 },
      { label: 'L', price: 100 }
    ] },
    { name: 'Color', type: 'text', price_mode: 'add', options: [
      { label: 'Black', price: 0 },
      { label: 'Brown', price: 20 }
    ] }
  ],
  variant_skus: null
};

// Same shoe, but one combination has its own price (cheaper than the formula).
const shoeSkuOverride = Object.assign({}, shoeSetAdd, {
  id: 'shoe-sku-override',
  variant_skus: Object.assign({}, shoeSetAdd.variant_skus, {
    'Color=Black|Size=S': { stock: 3, price: 90 },
    'Color=Brown|Size=L': { stock: 1, price: 999 }
  })
});

// Pre-price_mode data: every group sets the price, last selected group wins.
const legacyTwoGroups = {
  id: 'legacy-two-groups', title: 'Legacy', price: 120, stock: 0, weight_grams: 50,
  variants: [
    { name: 'Size', type: 'text', options: [
      { label: 'M', price: 120, weight_grams: 100, stock: 20 },
      { label: 'L', price: 130, weight_grams: 110, stock: 7 }
    ] },
    { name: 'Color', type: 'text', options: [
      { label: 'Red', price: 150, weight_grams: 200, stock: 10 },
      { label: 'Blue', price: 160, weight_grams: 0, stock: 0 }
    ] }
  ]
};

const legacySingleGroup = {
  id: 'legacy-single', title: 'Legacy single', price: 500, stock: 0, weight_grams: 40,
  variants: [
    { name: 'Size', type: 'text', options: [
      { label: 'S', price: 500, weight_grams: 300, stock: 50 },
      { label: 'M', price: 550, weight_grams: 0, stock: 0 },
      { label: 'L', price: 600, stock: -1 }
    ] }
  ]
};

// Legacy `delta` (relative) option alongside an absolute one.
const legacyDelta = {
  id: 'legacy-delta', title: 'Legacy delta', price: 100, stock: -1, weight_grams: 0,
  variants: [
    { name: 'Size', type: 'text', options: [
      { label: 'Small', price: 100 },
      { label: 'Large', delta: 50 }
    ] }
  ]
};

const noVariant = {
  id: 'no-variant', title: 'Plain', price: 80, stock: 9, weight_grams: 120, variants: []
};

// Non-ASCII group/option names (Thai) must key and price the same way.
const thaiSetAdd = {
  id: 'thai-set-add', title: 'รองเท้า', price: 100, stock: 0, weight_grams: 0,
  variants: [
    { name: 'ไซส์', type: 'text', price_mode: 'set', options: [
      { label: 'S', price: 100 }, { label: 'M', price: 150 }
    ] },
    { name: 'สี', type: 'text', price_mode: 'add', options: [
      { label: 'ดำ', price: 0 }, { label: 'น้ำตาล', price: 20 }
    ] }
  ],
  variant_skus: null
};

function clone(v) { return JSON.parse(JSON.stringify(v)); }

module.exports = {
  shoeSetAdd, addOnly, brandSizeColor, shoeSkuOverride,
  legacyTwoGroups, legacySingleGroup, legacyDelta, noVariant, thaiSetAdd,
  clone
};
