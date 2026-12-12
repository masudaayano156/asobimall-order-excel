import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {classifyCatalogProduct} from '../dist/categories.mjs';
import {suggestPostmallHs} from '../dist/postmall-hs.mjs';

const read = file => fs.readFile(new URL('../dist/' + file, import.meta.url), 'utf8').then(JSON.parse);
const [catalog, registry, general] = await Promise.all(['catalog.json', 'product-classifications.json', 'general-config.json'].map(read));
const jimpass = new Map(registry.codeSources.jimpass.categories.map(c => [c.code, c]));
const hoottown = new Map(general.categories.map(c => [c.code, c]));
const verifiedHs = new Set(['330300','391990','392410','392610','392640','392690','420292','482110','490199','490900','491000','491191','610910','610990','611020','611030','611595','611596','630260','630291','630293','650500','691110','691200','732393','852349','851310','950300','950440','950490','960810','961700','711719']);
const rows = catalog.products.map(product => {
  const classification = classifyCatalogProduct(product);
  return {product, classification, hs: suggestPostmallHs({product, classification})};
});

test('all catalog proposals resolve to the correct provider codebooks and no goods use generic steel/plastic ETC', () => {
  assert.equal(catalog.coverage.complete, true);
  assert.equal(rows.length, catalog.coverage.expectedProducts);
  assert.equal(rows.length, registry.reviewScope.catalogProducts);
  assert.equal(new Set(rows.map(({product}) => product.id)).size, rows.length);
  for (const {product, classification: c} of rows) {
    if (c.nonPhysical) continue;
    if (c.jimpassCode) {
      const entry = jimpass.get(c.jimpassCode); assert.ok(entry, product.code);
      assert.equal(c.jimpassLabel, entry.label, product.code);
    }
    if (c.generalCode) {
      const entry = hoottown.get(c.generalCode); assert.ok(entry, product.code);
      assert.equal(c.generalLabel, entry.item, product.code);
      assert.ok(!/미국센터만/.test(entry.category), product.code);
      assert.ok(!['290','291'].includes(c.generalCode), product.code);
    }
  }
});

test('all HS proposals have verified headings, explicit review status and public primary-source links', () => {
  for (const {product, classification, hs} of rows) {
    if (classification.nonPhysical) { assert.equal(hs, null, product.code); continue; }
    if (!hs) continue;
    assert.match(hs.code, /^\d{6}$/); assert.ok(verifiedHs.has(hs.code), product.code);
    assert.equal(hs.requiresReview, true); assert.ok(hs.reason); assert.ok(hs.ruleId);
    const url = new URL(hs.sourceUrl); assert.equal(url.protocol, 'https:');
    assert.ok(['www.postmall.net','www.wcoomd.org','www.customs.go.jp'].includes(url.hostname));
    if (/clothing|tshirt|hoodie|sweatshirt|towel|pouch|bag|candy|food|powerbank|perfume|drinkware/.test(classification.kind)) assert.notEqual(hs.ruleId, 'user-requested-other-toy-default-v1', product.code);
  }
});

test('published all-provider coverage counts match live catalog proposals and exclude nonphysical rights', async () => {
  const report = await read('classification-coverage.json');
  for (const [provider, field] of [['jimpass','jimpassCode'],['hoottown','generalCode']]) {
    const proposed = rows.filter(r => !r.classification.nonPhysical && r.classification[field]).length;
    assert.equal(report.providerCoverage[provider].proposed, proposed);
  }
  assert.equal(report.providerCoverage.postmall.proposed, rows.filter(r => !r.classification.nonPhysical && r.hs).length);
  assert.equal(report.providerCoverage.excludedNonPhysical, rows.filter(r => r.classification.nonPhysical).length);
  assert.equal(report.products.length, rows.length);
});

test('reviewed postcard frames, photo albums and dimensional stickers do not receive print or flat-film HS codes', () => {
  const byCode = new Map(rows.map(row => [row.product.code, row]));
  for (const [code, kind] of [['HC-075','acrylic_photo_frame'], ['HC-076','acrylic_photo_frame'], ['CS-0383','photo_holder'], ['CS-0382','dimensional_sticker']]) {
    const row = byCode.get(code);
    assert.equal(row.classification.kind, kind, code);
    assert.equal(row.classification.source, 'product-detail', code);
    assert.equal(row.hs, null, code);
  }
  assert.equal(byCode.get('FZ-00711').classification.generalCode, '130');
  assert.equal(byCode.get('CS-0408').hs.code, '691200');
  assert.equal(byCode.get('LARME-003').classification.evidence.material, '素材: PP');
  assert.equal(byCode.get('LARME-003').hs, null);
});

test('paper and clear trading cards have distinct evidence, and mixed sets keep HS open for review', () => {
  const byCode = new Map(rows.map(row => [row.product.code, row]));
  for (const code of ['FZ-00728', 'CT-00380', 'SS-0261', 'CS-0433', 'MS-00047']) {
    const row = byCode.get(code);
    assert.equal(row.classification.evidence.material, '素材: 紙', code);
    assert.equal(row.hs?.code, '491191', code);
  }
  for (const code of ['FZ-00729', 'CT-00381', 'SS-0262', 'CS-0434', 'MS-00048']) {
    const row = byCode.get(code);
    assert.equal(row.classification.evidence.material, '素材: PP', code);
    assert.equal(row.hs, null, code);
  }
  for (const code of ['FZ-00730', 'CT-00382', 'SS-0263', 'CS-0435', 'MS-00049', 'KPP-90001']) {
    const row = byCode.get(code);
    assert.equal(row.classification.source, 'product-detail', code);
    assert.equal(row.classification.requiresReview, true, code);
    assert.equal(row.hs, null, code);
  }
});
