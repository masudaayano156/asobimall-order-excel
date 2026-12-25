import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {classifyCatalogProduct} from '../dist/categories.mjs';
import {postmallGoodsGuide, suggestPostmallHs} from '../dist/postmall-hs.mjs';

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
    assert.match(hs.code, /^\d{6}$/);
    if(hs.code==='950590'){
      assert.equal(product.code,'MS-0052');
      assert.equal(hs.sourceUrl,'https://unipass.customs.go.kr/clip/prlstclsfsrch/retrieveDmstPrlstClsfCaseDtl.do?rrdcNo=0072026004445');
    }else assert.ok(verifiedHs.has(hs.code), product.code);
    assert.equal(hs.requiresReview, true); assert.ok(hs.reason); assert.ok(hs.ruleId);
    const url = new URL(hs.sourceUrl); assert.equal(url.protocol, 'https:');
    assert.ok(['www.postmall.net','www.wcoomd.org','www.customs.go.jp','unipass.customs.go.kr'].includes(url.hostname));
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
    assert.equal(row.hs.code, '491191', code);
    assert.equal(row.hs.estimated, true);
    assert.equal(row.hs.ruleId, 'printed-pp-portrait-v1');
  }
  for (const code of ['FZ-00730', 'CT-00382', 'SS-0263', 'CS-0435', 'MS-00049', 'KPP-90001']) {
    const row = byCode.get(code);
    assert.equal(row.classification.source, 'product-detail', code);
    assert.equal(row.classification.requiresReview, true, code);
    assert.equal(row.hs, null, code);
  }
});

test('reviewed merchandise offers specific choices and preserves uncertain content as a draft', () => {
  const byCode = new Map(rows.map(row => [row.product.code, row]));
  for(const code of ['KL-0031','KL-0034','CT-00385','FZ-00731','CT-00383','SS-0264','CS-0436','MS-00050']){
    const row=byCode.get(code);
    assert.equal(row.hs.code,'630260',code);
    assert.equal(row.hs.estimated,true);
    assert.ok(postmallGoodsGuide(row).choices.some(([value])=>value==='630291'));
  }
  const logo=byCode.get('MS-0053');
  assert.equal(logo.hs,null);
  assert.deepEqual(postmallGoodsGuide(logo).choices.map(([value])=>value),['630260','630291','630293']);
  const lamp=byCode.get('MS-0052');
  assert.equal(lamp.hs.code,'950590');
  assert.equal(lamp.hs.estimated,true);
  const capsule=byCode.get('CS-0435');
  assert.deepEqual(postmallGoodsGuide(capsule).choices.map(([value])=>value),['711719','392690','401699','482010']);
  assert.equal(postmallGoodsGuide(byCode.get('KPP-90001')).choices[0][0],'852349');
  for(const row of [capsule,logo,lamp,byCode.get('CS-0434')]){
    const changed={...row.product,id:0};
    assert.equal(postmallGoodsGuide({...row,product:changed}),null);
    const classification=structuredClone(row.classification);
    classification.evidence.descriptionSha256='0'.repeat(64);
    assert.equal(postmallGoodsGuide({...row,classification}),null);
  }
});

test('December 25 additions classify mugs, pouches, booklets, clear cards, dimensional stickers, and historical items accurately', () => {
  const byCode = new Map(rows.map(row => [row.product.code, row]));
  for (const code of ['FZ-00737', 'CT-00390', 'SS-0270', 'CS-0442', 'MS-0058']) {
    const row = byCode.get(code);
    assert.equal(row.classification.evidence.material, '素材: PP', code);
    assert.equal(row.hs.code, '491191', code);
    assert.equal(row.hs.estimated, true, code);
    assert.equal(row.hs.ruleId, 'printed-pp-portrait-v1', code);
  }
  for (const code of ['KLF-0053', 'KLF-0054', 'KLF-0055', 'KLF-0056', 'KLF-0057', 'FZ-00720']) {
    const row = byCode.get(code);
    assert.equal(row.classification.kind, 'ceramic_mug', code);
    assert.equal(row.classification.jimpassCode, '180', code);
    assert.equal(row.classification.generalCode, '131', code);
    assert.equal(row.hs.code, '691200', code);
  }
  for (const code of ['KLF-0058', 'KLF-0059', 'KLF-0060', 'KLF-0061', 'KLF-0062']) {
    const row = byCode.get(code);
    assert.equal(row.classification.kind, 'drawstring_pouch', code);
    assert.equal(row.classification.jimpassCode, '6', code);
    assert.equal(row.classification.generalCode, '059', code);
    assert.equal(row.hs.code, '420292', code);
  }
  assert.equal(byCode.get('ASB-CT0072').classification.kind, 'printed_book');
  assert.equal(byCode.get('ASB-CT0072').hs.code, '490199');
  assert.equal(byCode.get('FZ-00724').classification.kind, 'dimensional_sticker');
  assert.equal(byCode.get('FZ-00724').hs, null);
  assert.equal(byCode.get('DAF-0035').classification.kind, 'portable_mirror');
  assert.equal(byCode.get('DAF-0035').classification.jimpassCode, '197');
  assert.equal(byCode.get('SS-0258').hs, null);
  assert.deepEqual(postmallGoodsGuide(byCode.get('SS-0258')).choices.map(([v]) => v), ['711719', '420292', '961511', '392690']);
  for (const code of ['ASB-LY0044-1', 'ASB-LY0044', 'ASB-LY0008-1', 'ASB-SS0082']) {
    const row = byCode.get(code);
    assert.equal(row.hs, null, code);
    assert.deepEqual(postmallGoodsGuide(row).choices.map(([v]) => v), ['630260', '630291', '630293'], code);
  }
  assert.equal(byCode.get('FM-0044').product.historicalOnly, true);
  assert.equal(byCode.get('ASB-FM0028').product.historicalOnly, true);
});
