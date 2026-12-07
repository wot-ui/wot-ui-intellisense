import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayVersion } from '../../src/utils/version-label';

test('版本显示名：v1、v2 小写，vx→X 大写', () => {
  assert.equal(displayVersion('v1'), 'v1');
  assert.equal(displayVersion('v2'), 'v2');
  assert.equal(displayVersion('vx'), 'X');
  assert.equal(displayVersion('VX'), 'X');
});
