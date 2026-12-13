import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeSource,
  detectDrift,
  formatSnapshot,
  type VersionSnapshot,
} from '../../src/services/version-snapshot';

function snap(overrides: Partial<VersionSnapshot> = {}): VersionSnapshot {
  return {
    family: 'v2',
    projectVersion: '2.5.1',
    source: 'cli',
    dataVersion: '2.5.1',
    builtinVersion: '2.5.1',
    ...overrides,
  };
}

test('describeSource：Open Wot CLI 显示数据版本与内置版本', () => {
  assert.equal(
    describeSource(snap({ source: 'cli', dataVersion: '2.5.1', builtinVersion: '2.4.0' })),
    'Open Wot CLI 2.5.1（内置 2.4.0）'
  );
  assert.equal(describeSource(snap({ source: 'builtin', builtinVersion: '2.4.0' })), '内置 2.4.0');
});

test('detectDrift：一致或无法判断时无告警', () => {
  assert.equal(detectDrift(snap({ projectVersion: '2.5.1', dataVersion: '2.5.1' })), null);
  assert.equal(detectDrift(snap({ projectVersion: 'latest', dataVersion: '2.5.1' })), null);
  assert.equal(detectDrift(snap({ projectVersion: '^2.5.0', dataVersion: '2.5.0' })), null);
});

test('detectDrift：数据落后项目时提示升级', () => {
  const msg = detectDrift(snap({ projectVersion: '2.6.0', dataVersion: '2.5.1' }));
  assert.ok(msg && msg.includes('落后'), `应提示落后: ${msg}`);
});

test('detectDrift：数据比项目新时提示', () => {
  const msg = detectDrift(snap({ projectVersion: '2.4.0', dataVersion: '2.5.1' }));
  assert.ok(msg && msg.includes('比项目新'), `应提示数据更新: ${msg}`);
});

test('formatSnapshot：包含三方版本与漂移告警', () => {
  const text = formatSnapshot(
    snap({ family: 'vx', projectVersion: '2.4.0', dataVersion: '2.5.1', builtinVersion: '2.4.0' })
  );
  assert.match(text, /组件线：X/);
  assert.match(text, /项目 wot-ui 版本：2\.4\.0/);
  assert.match(text, /Open Wot CLI 2\.5\.1/);
  assert.match(text, /内置文档版本：2\.4\.0/);
  assert.match(text, /⚠/);
});
