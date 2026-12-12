import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub } from '../helpers/vscode-stub';

installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ComponentCacheManager } = require('../../src/services/cache/cache-manager');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { CssVarProvider } = require('../../src/providers/css-var-provider');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ExtensionState } = require('../../src/services/state');

async function setup() {
  const extensionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'wot-cssvar-'));
  const cacheManager = ComponentCacheManager.getInstance({ extensionPath });
  await cacheManager.saveComponentData('v2', 'button', {
    name: 'button',
    version: 'v2',
    documentation: '按钮',
    lastUpdated: 0,
    cssVars: [
      { name: '--wot-button-primary-bg', defaultValue: '$primary-6', description: '主类型背景色' },
      { name: '--wot-button-radius-main', defaultValue: '4px', description: '默认圆角' },
    ],
  });
  const state = ExtensionState.getInstance();
  state.setEnabled(true);
  state.setDetecting(false);
  state.setActiveVersion('v2');
  return new CssVarProvider(cacheManager);
}

function hoverDoc(varName: string, lineText: string) {
  const start = lineText.indexOf(varName);
  return {
    languageId: 'vue',
    getWordRangeAtPosition: () => ({
      start: { line: 0, character: start },
      end: { line: 0, character: start + varName.length },
    }),
    getText: () => varName,
    lineAt: () => ({ text: lineText }),
  };
}

function completionDoc(lineText: string) {
  return {
    languageId: 'vue',
    lineAt: () => ({ text: lineText }),
  };
}

test('hover：--wot-* 显示组件 / 默认值 / 说明', async () => {
  const provider = await setup();
  const doc = hoverDoc('--wot-button-primary-bg', 'background: var(--wot-button-primary-bg, red);');
  const hover: any = provider.provideHover(doc, { line: 0, character: 25 });
  assert.ok(hover, '应有 hover');
  const text = String(hover.contents.value);
  assert.match(text, /--wot-button-primary-bg/);
  assert.match(text, /button/);
  assert.match(text, /\$primary-6/);
  assert.match(text, /主类型背景色/);
});

test('hover：非 --wot- 变量返回 null', async () => {
  const provider = await setup();
  const doc = hoverDoc('--other-var', 'color: var(--other-var);');
  assert.equal(provider.provideHover(doc, { line: 0, character: 15 }), null);
});

test('补全：--wot-button- 前缀列出候选', async () => {
  const provider = await setup();
  const line = 'color: var(--wot-button-pri';
  const items: any[] = provider.provideCompletionItems(completionDoc(line), {
    line: 0,
    character: line.length,
  });
  const labels = items.map((item) => item.label);
  assert.ok(labels.includes('--wot-button-primary-bg'), `应包含 primary-bg: ${labels.join(',')}`);
  assert.ok(!labels.includes('--wot-button-radius-main'), 'radius-main 不应匹配 pri 前缀');
});

test('补全：无 --wot- 前缀返回空', async () => {
  const provider = await setup();
  const line = 'color: red';
  const items: any[] = provider.provideCompletionItems(completionDoc(line), {
    line: 0,
    character: line.length,
  });
  assert.equal(items.length, 0);
});
