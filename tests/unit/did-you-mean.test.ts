import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levenshtein, closestMatch } from '../../src/utils/did-you-mean';

test('levenshtein：基本编辑距离', () => {
  assert.equal(levenshtein('type', 'type'), 0);
  assert.equal(levenshtein('typ', 'type'), 1);
  assert.equal(levenshtein('clik', 'click'), 1);
});

test('closestMatch：命中最近且不超过阈值', () => {
  const candidates = ['type', 'variant', 'size', 'disabled'];
  assert.equal(closestMatch('typ', candidates, 2), 'type');
  assert.equal(closestMatch('varaint', candidates, 2), 'variant');
  assert.equal(closestMatch('zzzzzz', candidates, 2), null);
});

test('closestMatch：大小写不敏感且精确命中优先', () => {
  assert.equal(closestMatch('Size', ['size', 'site'], 2), 'size');
});
