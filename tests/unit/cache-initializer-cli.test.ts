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
const { CacheInitializer } = require('../../src/services/cache/cache-initializer');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { buildCliDataset } = require('../../src/services/data/cli-source');

function tmp(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('CacheInitializer：使用外部 CLI 数据集，来源标记为 cli 且合并 cssVars / demos', async () => {
  // 无磁盘数据；仅通过 externalDataset 注入
  const emptyWorkspace = tmp('wot-ci-cli-ws-');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const vscode = require('vscode');
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: emptyWorkspace } }];

  const storage = tmp('wot-ci-cli-store-');
  const context = {
    extensionPath: path.resolve(__dirname, '../../..'),
    globalStorageUri: { fsPath: storage },
  };
  const cacheManager = ComponentCacheManager.getInstance(context);
  const initializer = new CacheInitializer(context);

  const dataset = buildCliDataset(
    [
      {
        tag: 'wd-button',
        doc: '# CLI Button',
        cssVars: [
          { name: '--wot-button-primary-bg', defaultValue: '$primary-6', description: '主类型背景色' },
        ],
        demos: [{ name: 'demo-1', title: '基础用法', description: 'd', code: '<wd-button />' }],
      },
    ],
    { version: '2.5.1', cliVersion: '1.3.1', library: 'ui' }
  );

  const result = await initializer.initialize('v2', undefined, '2.5.1', {
    externalDataset: dataset,
  });
  assert.equal(result.source, 'cli');
  assert.equal(result.dataVersion, '2.5.1');
  assert.equal(result.builtinVersion, '2.5.1');

  const button = cacheManager.getComponentData('v2', 'button');
  assert.ok(button, 'button 应被缓存（doc 回退内置 md，cssVars/demos 来自 CLI）');
  assert.equal(button!.cssVars?.length, 1, '应合并 CLI cssVars');
  assert.equal(button!.cssVars![0].name, '--wot-button-primary-bg');
  assert.equal(button!.demos?.length, 1, '应合并 CLI demos');
  assert.equal(button!.demos![0].code, '<wd-button />');
});
