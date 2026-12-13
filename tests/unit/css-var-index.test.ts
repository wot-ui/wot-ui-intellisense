import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCssVarIndex,
  buildThemeVarIndex,
  suggestCssVars,
  suggestThemeVars,
  lookupCssVar,
  resolveCssVarName,
} from '../../src/services/css-var-index';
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
    name: 'action-sheet',
    version: 'vx',
    documentation: '',
    lastUpdated: 0,
    cssVars: [
      {
        name: 'actionSheetActionBg',
        token: 'action-sheet-action-bg',
        defaultValue: '#FFFFFFFF',
        description: 'Wot UI X themeVars（浅色默认值）',
      },
    ],
  },
];

test('resolveCssVarName：兼容 v2 原名与 vx 驼峰+token', () => {
  assert.equal(
    resolveCssVarName({ name: '--wot-button-primary-bg', description: '' }),
    '--wot-button-primary-bg'
  );
  assert.equal(
    resolveCssVarName({ name: 'actionSheetActionBg', token: 'action-sheet-action-bg', description: '' }),
    '--wot-action-sheet-action-bg'
  );
  assert.equal(
    resolveCssVarName({ name: 'someCamelName', description: '' }),
    '--wot-some-camel-name'
  );
});

test('buildCssVarIndex：v2 / vx 都归一化为 --wot-* 并带组件信息', () => {
  const index = buildCssVarIndex(components);
  assert.equal(index.size, 3);

  const button = lookupCssVar(index, '--wot-button-primary-bg');
  assert.equal(button.length, 1);
  assert.equal(button[0].component, 'button');
  assert.equal(button[0].defaultValue, '$primary-6');

  const sheet = lookupCssVar(index, '--wot-action-sheet-action-bg');
  assert.equal(sheet.length, 1);
  assert.equal(sheet[0].component, 'action-sheet');
});

test('suggestCssVars：按前缀过滤并排序', () => {
  const index = buildCssVarIndex(components);
  assert.deepEqual(
    suggestCssVars(index, '--wot-button-').map((v) => v.name),
    ['--wot-button-primary-bg', '--wot-button-radius-main']
  );
  assert.equal(suggestCssVars(index, '--wot-action-sheet-').length, 1);
  assert.equal(suggestCssVars(index, '--wot-nope-').length, 0);
});

test('空 cssVars 不影响索引', () => {
  const index = buildCssVarIndex([{ name: 'x', version: 'v2', documentation: '', lastUpdated: 0 }]);
  assert.equal(index.size, 0);
});

test('buildThemeVarIndex：仅收录 X 的驼峰 themeVar，跳过 v2 的 --wot-*', () => {
  const index = buildThemeVarIndex(components);
  assert.equal(index.size, 1, '只有 vx 的驼峰变量进入主题变量索引');
  assert.ok(index.has('actionSheetActionBg'));
  const entry = index.get('actionSheetActionBg')![0];
  assert.equal(entry.component, 'action-sheet');
  assert.equal(entry.cssName, '--wot-action-sheet-action-bg');
  assert.equal(entry.token, 'action-sheet-action-bg');
});

test('suggestThemeVars：按驼峰前缀（大小写不敏感）过滤', () => {
  const index = buildThemeVarIndex(components);
  assert.deepEqual(
    suggestThemeVars(index, 'actionSheet').map((v) => v.name),
    ['actionSheetActionBg']
  );
  assert.equal(suggestThemeVars(index, 'actionsheet').length, 1);
  assert.equal(suggestThemeVars(index, 'button').length, 0);
});
