import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCssVarIndex, suggestCssVars, lookupCssVar } from '../../src/services/css-var-index';
import type { ComponentData } from '../../src/types/component';

const components: ComponentData[] = [
  {
    name: 'button',
    version: 'v2',
    documentation: '',
    lastUpdated: 0,
    cssVars: [
      { name: '--wot-button-primary-bg', defaultValue: '$primary-6', description: '主类型背景色' },
      { name: '--wot-button-radius-main', defaultValue: '4px', description: '默认圆角' },
    ],
  },
  {
    name: 'tag',
    version: 'v2',
    documentation: '',
    lastUpdated: 0,
    cssVars: [{ name: '--wot-tag-bg', description: '标签背景' }],
  },
];

test('buildCssVarIndex：按变量名索引并带组件信息', () => {
  const index = buildCssVarIndex(components);
  assert.equal(index.size, 3);
  const entries = lookupCssVar(index, '--wot-button-primary-bg');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].component, 'button');
  assert.equal(entries[0].defaultValue, '$primary-6');
});

test('suggestCssVars：按前缀过滤并排序', () => {
  const index = buildCssVarIndex(components);
  const buttonVars = suggestCssVars(index, '--wot-button-');
  assert.deepEqual(
    buttonVars.map((v) => v.name),
    ['--wot-button-primary-bg', '--wot-button-radius-main']
  );
  assert.equal(suggestCssVars(index, '--wot-tag-').length, 1);
  assert.equal(suggestCssVars(index, '--wot-nope-').length, 0);
});

test('空 cssVars 不影响索引', () => {
  const index = buildCssVarIndex([{ name: 'x', version: 'v2', documentation: '', lastUpdated: 0 }]);
  assert.equal(index.size, 0);
});
