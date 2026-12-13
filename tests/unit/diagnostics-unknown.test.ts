import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub, FakeDocument } from '../helpers/vscode-stub';

installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ComponentCacheManager } = require('../../src/services/cache/cache-manager');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { WotUIDiagnosticProvider } = require('../../src/providers/diagnostics');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ExtensionState } = require('../../src/services/state');

async function setup() {
  const extensionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'wot-diag-unknown-'));
  const cacheManager = ComponentCacheManager.getInstance({ extensionPath });
  await cacheManager.saveComponentData('v2', 'button', {
    name: 'button',
    version: 'v2',
    documentation: '按钮',
    props: [
      { name: 'type', type: 'string', values: ['primary', 'success'], description: '类型' },
      { name: 'size', type: 'string', description: '尺寸' },
    ],
    events: [],
    externalClasses: [{ name: 'custom-class', description: '自定义类' }],
    lastUpdated: 0,
  });
  const state = ExtensionState.getInstance();
  state.setEnabled(true);
  state.setDetecting(false);
  state.setActiveVersion('v2');
  return new WotUIDiagnosticProvider({ extensionPath });
}

test('未知属性：给出拼写纠错建议 / 无建议也报未知', async () => {
  const provider = await setup();
  const doc = new FakeDocument('<wd-button typ="primary" bogus="x">');
  const messages = provider.computeDiagnostics(doc).map((d: any) => d.message);

  assert.ok(messages.some((m: string) => m.includes('typ') && m.includes('type')), `应提示 typ -> type: ${messages.join(' | ')}`);
  assert.ok(messages.some((m: string) => m.includes('bogus') && m.includes('无此属性')), `应提示 bogus 未知: ${messages.join(' | ')}`);
});

test('已知属性/全局属性/外部样式类不报未知', async () => {
  const provider = await setup();
  const doc = new FakeDocument('<wd-button type="primary" size="large" class="a" custom-class="b" :foo="x">');
  const messages = provider.computeDiagnostics(doc).map((d: any) => d.message);
  assert.equal(messages.length, 0, `不应有诊断: ${messages.join(' | ')}`);
});

test('未知组件标签被提示', async () => {
  const provider = await setup();
  const doc = new FakeDocument('<wd-notreal></wd-notreal>');
  const messages = provider.computeDiagnostics(doc).map((d: any) => d.message);
  assert.ok(messages.some((m: string) => m.includes('未知组件') && m.includes('wd-notreal')), messages.join(' | '));
});

test('uni-app 常见全局属性（hover-class 等）不被误报为未知属性', async () => {
  const provider = await setup();
  const doc = new FakeDocument(
    '<wd-button type="primary" hover-class="btn-hover" hover-start-time="20" hover-stay-time="70" hover-stop-propagation></wd-button>'
  );
  const messages = provider.computeDiagnostics(doc).map((d: any) => d.message);
  assert.equal(messages.length, 0, `不应有诊断: ${messages.join(' | ')}`);
});
