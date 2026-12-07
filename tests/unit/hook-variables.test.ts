import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub, FakeDocument } from '../helpers/vscode-stub';

const vscode = installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { HookHoverProvider } = require('../../src/providers/hook-hover-provider');

const extensionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'wot-hook-'));
const provider = new HookHoverProvider({ extensionPath });

test('识别 Hook 导入、变量与成员调用', async () => {
  const text = [
    "import { useToast } from 'wot-design-uni'",
    'const toast = useToast()',
    'toast.show()',
  ].join('\n');
  const document = new FakeDocument(text);
  await provider.analyzeHookVariables(document);

  const imported = provider.detectHookImport(document, new vscode.Position(0, 10));
  assert.ok(imported);
  assert.equal(imported.hookName, 'useToast');

  const variable = provider.detectHookVariable(document, new vscode.Position(1, 7));
  assert.ok(variable);
  assert.equal(variable.hookName, 'useToast');

  const call = provider.detectHookMethodCall(document, new vscode.Position(2, 10));
  assert.ok(call);
  assert.equal(call.hookName, 'useToast');
  assert.equal(call.methodName, 'show');
});

test('别名导入被还原为原始 Hook 名', async () => {
  const text = [
    "import { useToast as myToast } from 'wot-design-uni'",
    'const t = myToast()',
  ].join('\n');
  const document = new FakeDocument(text);
  await provider.analyzeHookVariables(document);

  const variable = provider.detectHookVariable(document, new vscode.Position(1, 7));
  assert.ok(variable);
  assert.equal(variable.hookName, 'useToast');
});

test('analyzeHookVariables：同一文档同一版本只扫描一次（命中缓存）', async () => {
  class CountingDocument extends FakeDocument {
    calls = 0;
    getText(range?: any): string {
      this.calls += 1;
      if (this.calls > 1) {
        throw new Error('缓存命中的文档不应再次全文扫描');
      }
      return super.getText(range);
    }
  }

  const document = new CountingDocument(
    ["import { useToast } from 'wot-design-uni'", 'const toast = useToast()'].join('\n'),
    { version: 1, uri: 'file:///cache/hit.vue' }
  );

  await provider.analyzeHookVariables(document);
  await provider.analyzeHookVariables(document);

  assert.equal(document.calls, 1, '同版本重复调用应命中缓存');
});

test('analyzeHookVariables：document.version 变化会重新解析', async () => {
  const uri = 'file:///cache/version.vue';
  const withHook = new FakeDocument(
    ["import { useToast } from 'wot-design-uni'", 'const toast = useToast()'].join('\n'),
    { version: 1, uri }
  );
  await provider.analyzeHookVariables(withHook);
  assert.ok(provider.detectHookVariable(withHook, new vscode.Position(1, 7)));

  const withoutHook = new FakeDocument('const a = 1', { version: 2, uri });
  await provider.analyzeHookVariables(withoutHook);
  assert.equal(provider.detectHookVariable(withoutHook, new vscode.Position(0, 6)), null);
});
