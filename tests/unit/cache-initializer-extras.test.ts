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
const { CacheInitializer } = require('../../src/services/cache/cache-initializer');

function tmp(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
}

test('CacheInitializer：初始化时把 open-wot 的 cssVars / demos 合并进组件数据', async () => {
  const project = tmp('wot-ci-proj-');
  const dataDir = path.join(project, 'node_modules', '@wot-ui', 'cli', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  writeJson(path.join(dataDir, 'versions.json'), { v2: { '2.5': '2.5.1' } });
  writeJson(path.join(dataDir, 'v2.json'), {
    version: '2.5.1',
    components: [
      {
        tag: 'wd-button',
        cssVars: [{ name: '--wot-button-primary-bg', defaultValue: '$primary-6', description: '主类型背景色' }],
        demos: [{ name: 'demo-1', title: '基础用法', description: 'd', code: '<wd-button />' }],
      },
    ],
  });
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: project } }];

  const storage = tmp('wot-ci-store-');
  const context = {
    extensionPath: path.resolve(__dirname, '../../..'),
    globalStorageUri: { fsPath: storage },
  };
  const cacheManager = ComponentCacheManager.getInstance(context);
  const initializer = new CacheInitializer(context);

  const result = await initializer.initialize('v2', undefined, '2.5.1');
  assert.equal(result.source, 'openwot');
  assert.equal(result.dataVersion, '2.5.1');
  assert.equal(result.builtinVersion, '2.5.1');

  const button = cacheManager.getComponentData('v2', 'button');
  assert.ok(button, 'button 应被缓存');
  assert.equal(button!.cssVars?.length, 1, '应合并 cssVars');
  assert.equal(button!.cssVars![0].name, '--wot-button-primary-bg');
  assert.equal(button!.demos?.length, 1, '应合并 demos');
  assert.equal(button!.demos![0].code, '<wd-button />');
});
