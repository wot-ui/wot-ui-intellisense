import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub } from '../helpers/vscode-stub';

const vscode = installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ComponentCacheManager } = require('../../src/services/cache/cache-manager');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { registerInsertDemoCommand } = require('../../src/commands/demo-insert');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ExtensionState } = require('../../src/services/state');

function captureCommands(): Record<string, (arg?: unknown) => Promise<void>> {
  const handlers: Record<string, (arg?: unknown) => Promise<void>> = {};
  vscode.commands.registerCommand = (name: string, cb: any) => {
    handlers[name] = cb;
    return { dispose() {} };
  };
  return handlers;
}

async function setupCache() {
  const extensionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'wot-demo-'));
  const cacheManager = ComponentCacheManager.getInstance({ extensionPath });
  await cacheManager.saveComponentData('v2', 'button', {
    name: 'button',
    version: 'v2',
    documentation: '',
    lastUpdated: 0,
    demos: [
      { name: 'demo-1', title: '基础用法', description: 'd', code: '<wd-button />' },
      { name: 'demo-2', title: '类型', description: 'd', code: '<wd-button type="primary" />' },
    ],
  });
  await cacheManager.saveComponentData('v2', 'tag', {
    name: 'tag',
    version: 'v2',
    documentation: '',
    lastUpdated: 0,
  });
  return cacheManager;
}

function setupState(version: 'v2' | null) {
  const state = ExtensionState.getInstance();
  state.setEnabled(true);
  state.setDetecting(false);
  state.setActiveVersion(version);
}

function register(cacheManager: any): Record<string, (arg?: unknown) => Promise<void>> {
  const handlers = captureCommands();
  registerInsertDemoCommand({ subscriptions: [] } as any, cacheManager);
  return handlers;
}

test('insertDemo：指定组件 → 选示例 → 插入代码', async () => {
  const cacheManager = await setupCache();
  const handler = register(cacheManager)['wot-ui-intellisense.insertDemo'];
  assert.ok(handler, '应注册 insertDemo 命令');

  setupState('v2');
  vscode.window.showQuickPick = async (items: any[]) => items[0];
  let inserted = '';
  vscode.window.activeTextEditor = {
    selection: { active: { line: 0, character: 0 } },
    edit: async (cb: any) => {
      cb({ insert: (_pos: unknown, text: string) => { inserted += text; } });
      return true;
    },
  };

  await handler('button');
  assert.equal(inserted, '<wd-button />');
});

test('insertDemo：无版本 → 提示尚未检测到版本', async () => {
  const cacheManager = await setupCache();
  const handler = register(cacheManager)['wot-ui-intellisense.insertDemo'];
  setupState(null);
  let msg = '';
  vscode.window.showInformationMessage = async (m: string) => { msg = m; return undefined; };
  await handler('button');
  assert.match(msg, /尚未检测到版本/);
});

test('insertDemo：组件无示例 → 提示暂无', async () => {
  const cacheManager = await setupCache();
  const handler = register(cacheManager)['wot-ui-intellisense.insertDemo'];
  setupState('v2');
  let msg = '';
  vscode.window.showInformationMessage = async (m: string) => { msg = m; return undefined; };
  await handler('tag');
  assert.match(msg, /暂无示例/);
});

test('insertDemo：无活动编辑器 → 报错', async () => {
  const cacheManager = await setupCache();
  const handler = register(cacheManager)['wot-ui-intellisense.insertDemo'];
  setupState('v2');
  vscode.window.showQuickPick = async (items: any[]) => items[0];
  vscode.window.activeTextEditor = undefined;
  let err = '';
  vscode.window.showErrorMessage = async (m: string) => { err = m; return undefined; };
  await handler('button');
  assert.match(err, /请先打开一个编辑器/);
});
