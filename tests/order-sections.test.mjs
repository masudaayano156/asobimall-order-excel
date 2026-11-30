import test from 'node:test';
import assert from 'node:assert/strict';
import {sumItemAmounts,sumKnownAmounts,formatOrderMoney} from '../dist/order-sections.mjs';

test('unknown quantities and prices never make partial or zero product totals look complete', () => {
  const good = {unitPrice:1500,quantity:2};
  assert.equal(sumItemAmounts([good,{unitPrice:0,quantity:1}]),3000);
  for (const bad of [{unitPrice:null,quantity:1},{unitPrice:1000,quantity:null},{unitPrice:1000,quantity:0},{unitPrice:1000,quantity:1.5},{unitPrice:-1,quantity:1},{unitPrice:Infinity,quantity:1}]) {
    assert.equal(sumItemAmounts([good,bad]),null);
    assert.equal(formatOrderMoney(sumItemAmounts([good,bad])),'확인 필요');
  }
  assert.equal(sumItemAmounts([]),0,'An intentionally empty shipping selection is a known zero.');
  assert.equal(formatOrderMoney(sumItemAmounts([{unitPrice:0,quantity:1}])),'¥0');
  assert.deepEqual(good,{unitPrice:1500,quantity:2});
});

test('an unknown fee in one order prevents a falsely complete combined shipping total', () => {
  assert.equal(sumKnownAmounts([880,0]),880);
  for (const missing of [null,undefined,NaN,Infinity,-1]) assert.equal(sumKnownAmounts([880,missing]),null);
  assert.equal(formatOrderMoney(sumKnownAmounts([null])),'확인 필요');
  assert.equal(formatOrderMoney(sumKnownAmounts([0])),'¥0');
});

test('foreign and mixed-currency preview values are never labeled as Japanese yen', () => {
  assert.equal(formatOrderMoney(1000,'EUR'),'€1,000');
  assert.equal(formatOrderMoney(1000,'GBP'),'£1,000');
  assert.equal(formatOrderMoney(1000,'USD'),'$1,000');
  assert.equal(formatOrderMoney(1000,'MIXED'),'통화 확인 필요');
  assert.equal(formatOrderMoney(null,'MIXED'),'확인 필요');
});
