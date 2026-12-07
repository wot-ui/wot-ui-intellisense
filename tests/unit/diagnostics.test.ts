import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub, FakeDocument } from '../helpers/vscode-stub';

const vscode = installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ComponentCacheManager } = require('../../src/services/cache/cache-manager');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { WotUIDiagnosticProvider } = require('../../src/providers/diagnostics');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ExtensionState } = require('../../src/services/state');

const extensionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'wot-diag-'));
const cacheManager = ComponentCacheManager.getInstance({ extensionPath });
const provider = new WotUIDiagnosticProvider({ extensionPath });

async function seed() {
  await cacheManager.saveComponentData('v2', 'button', {
    name: 'button',
    version: 'v2',
    documentation: '按钮',
    props: [
      { name: 'type', type: 'enum', values: ['primary', 'success'], description: '类型' },
      { name: 'disabled', type: 'boolean', description: '是否禁用' },
      { name: 'size', type: 'string', description: '尺寸' },
    ],
    events: [],
    externalClasses: [],
    lastUpdated: 0,
  });
  const state = ExtensionState.getInstance();
  state.setEnabled(true);
  state.setDetecting(false);
  state.setActiveVersion('v2');
}

test('诊断：枚举值非法 / 布尔值非法各报一条 warning，且范围精确', async () => {
  await seed();
  const document = new FakeDocument('<wd-button type="danger" disabled="yes">');
  const diagnostics = provider.computeDiagnostics(document);

  assert.equal(diagnostics.length, 2);
  const messages = diagnostics.map((d: any) => d.message);
  assert.ok(messages.some((m: string) => m.includes('danger') && m.includes('primary')));
  assert.ok(messages.some((m: string) => m.includes('true / false')));

  const enumDiag = diagnostics.find((d: any) => d.message.includes('danger'));
  assert.equal(document.getText(enumDiag.range), 'danger', '诊断范围应精确覆盖属性值');
});

test('诊断：合法枚举值 / 合法布尔值不报错', async () => {
  await seed();
  const document = new FakeDocument('<wd-button type="primary" disabled="true">');
  assert.equal(provider.computeDiagnostics(document).length, 0);
});

test('诊断：动态绑定与自由字符串属性不校验', async () => {
  await seed();
  const document = new FakeDocument('<wd-button :type="expr" size="whatever">');
  assert.equal(provider.computeDiagnostics(document).length, 0, '动态绑定与无枚举属性不应报错');
});

test('诊断：ts 文档不参与属性校验', async () => {
  await seed();
  const document = new FakeDocument('<wd-button type="danger">', { languageId: 'typescript' });
  assert.equal(provider.computeDiagnostics(document).length, 0);
});

test('诊断：检测中不校验', async () => {
  await seed();
  const state = ExtensionState.getInstance();
  state.setDetecting(true);
  try {
    const document = new FakeDocument('<wd-button type="danger">');
    assert.equal(provider.computeDiagnostics(document).length, 0);
  } finally {
    state.setDetecting(false);
  }
});
