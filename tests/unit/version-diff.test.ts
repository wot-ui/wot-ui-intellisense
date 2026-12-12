import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  diffDatasets,
  formatDiffReport,
  type SnapshotComponent,
  type VersionDataset,
} from '../../src/services/version-diff';

function comp(partial: Partial<SnapshotComponent> & { tag: string }): SnapshotComponent {
  return { props: [], events: [], slots: [], cssVars: [], ...partial };
}

function dataset(list: SnapshotComponent[]): VersionDataset {
  return new Map(list.map((c) => [c.tag, c]));
}

const from = dataset([
  comp({
    tag: 'wd-button',
    props: [
      { name: 'type', type: 'string', values: ['a', 'b'], default: 'a', description: '' },
      { name: 'legacy', type: 'string', description: '' },
    ],
    events: [{ name: 'click', description: '' }],
    slots: [{ name: 'default', description: '默认' }],
    cssVars: [{ name: '--wot-button-bg', defaultValue: 'red', description: '' }],
  }),
  comp({ tag: 'wd-old' }),
]);

const to = dataset([
  comp({
    tag: 'wd-button',
    props: [{ name: 'type', type: 'string', values: ['a', 'b', 'c'], default: 'b', description: '' }],
    events: [
      { name: 'click', description: '' },
      { name: 'change', description: '' },
    ],
    slots: [{ name: 'default', description: '默认' }],
    cssVars: [
      { name: '--wot-button-bg', defaultValue: 'blue', description: '' },
      { name: '--wot-button-radius', defaultValue: '4px', description: '' },
    ],
  }),
  comp({ tag: 'wd-new' }),
]);

test('diffDatasets：组件新增 / 移除 / 变更统计', () => {
  const diff = diffDatasets(from, to, '2.4.0', '2.5.1');
  assert.equal(diff.summary.addedComponents, 1);
  assert.equal(diff.summary.removedComponents, 1);
  assert.equal(diff.summary.changedComponents, 1);
});

test('diffDatasets：属性可选值/默认值变更、事件新增、CSS 变量变更+新增', () => {
  const diff = diffDatasets(from, to, '2.4.0', '2.5.1');
  const button = diff.components.find((c) => c.tag === 'wd-button');
  assert.ok(button);
  assert.equal(button!.status, 'changed');

  const propChange = button!.props.find((p) => p.name === 'type');
  assert.equal(propChange?.kind, 'changed');
  assert.match(propChange!.detail || '', /可选值/);
  assert.match(propChange!.detail || '', /默认值/);

  assert.ok(button!.events.some((e) => e.name === 'change' && e.kind === 'added'));

  const cssChanged = button!.cssVars.find((c) => c.name === '--wot-button-bg');
  assert.equal(cssChanged?.kind, 'changed');
  const cssAdded = button!.cssVars.find((c) => c.name === '--wot-button-radius');
  assert.equal(cssAdded?.kind, 'added');
});

test('diffDatasets：vx 驼峰 + token 归一化后参与对比', () => {
  const a = dataset([
    comp({
      tag: 'wd-action-sheet',
      cssVars: [{ name: 'actionSheetActionBg', token: 'action-sheet-action-bg', defaultValue: '#fff', description: '' }],
    }),
  ]);
  const b = dataset([
    comp({
      tag: 'wd-action-sheet',
      cssVars: [{ name: 'actionSheetActionBg', token: 'action-sheet-action-bg', defaultValue: '#000', description: '' }],
    }),
  ]);
  const diff = diffDatasets(a, b, '2.5.0', '2.5.1');
  const sheet = diff.components.find((c) => c.tag === 'wd-action-sheet');
  const change = sheet?.cssVars.find((c) => c.name === '--wot-action-sheet-action-bg');
  assert.equal(change?.kind, 'changed');
});

test('formatDiffReport：包含标题/汇总/标记，且无差异时给出提示', () => {
  const report = formatDiffReport(diffDatasets(from, to, '2.4.0', '2.5.1'));
  assert.match(report, /# Wot UI 版本差异：2\.4\.0 → 2\.5\.1/);
  assert.match(report, /新增组件/);
  assert.match(report, /➕/);
  assert.match(report, /➖/);
  assert.match(report, /✏️/);
  assert.match(report, /🗑 移除组件/);
  assert.match(report, /--wot-button-radius/);

  const empty = formatDiffReport(diffDatasets(from, from, '2.4.0', '2.4.0'));
  assert.match(empty, /没有检测到差异/);
});
