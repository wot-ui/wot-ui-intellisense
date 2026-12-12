import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub } from '../helpers/vscode-stub';

const vscode = installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { createDocSource } = require('../../src/services/data/doc-source');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { buildCliDataset } = require('../../src/services/data/cli-source');

function tmp(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeExtension(version: 'v1' | 'v2' | 'vx', docs: Record<string, string>): string {
  const extensionPath = tmp('wot-ext-');
  for (const [name, content] of Object.entries(docs)) {
    const file = path.join(extensionPath, 'component', version, `${name}.md`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return extensionPath;
}

function makeProjectWithData(files: Record<string, unknown>, versions: unknown): string {
  const project = tmp('wot-proj-');
  const dataDir = path.join(project, 'node_modules', '@wot-ui', 'cli', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'versions.json'), JSON.stringify(versions));
  for (const [name, data] of Object.entries(files)) {
    fs.writeFileSync(path.join(dataDir, name), JSON.stringify(data));
  }
  return project;
}

function setWorkspace(folder: string | null): void {
  vscode.workspace.workspaceFolders = folder ? [{ uri: { fsPath: folder } }] : [];
}

test('外部 CLI 数据源优先：doc / cssVars / demos，缺组件回退内置', () => {
  const extensionPath = makeExtension('v2', {
    button: '# BUILTIN Button',
    'use-message': '# BUILTIN UseMessage',
  });
  setWorkspace(tmp('wot-empty-cli-'));

  const dataset = buildCliDataset(
    [
      {
        tag: 'wd-button',
        doc: '# CLI Button',
        cssVars: [{ name: '--wot-button-bg', defaultValue: 'red', description: '背景' }],
        demos: [{ name: 'd1', title: '基础', description: '', code: '<wd-button/>' }],
      },
    ],
    { version: '2.5.1', cliVersion: '1.3.1', library: 'ui' }
  );

  const source = createDocSource({
    extensionPath,
    version: 'v2',
    builtinPackageVersion: '2.5.1',
    projectVersion: '2.5.1',
    externalDataset: dataset,
  });

  assert.equal(source.kind, 'cli');
  assert.equal(source.dataVersion, '2.5.1');

  const button = source.getDoc({ tag: 'wd-button' }, 'v2');
  assert.ok(button);
  assert.match(button!.doc, /CLI Button/);
  assert.equal(button!.docFile, 'button');

  const extras = source.getExtras({ tag: 'wd-button' });
  assert.ok(extras?.cssVars?.length);
  assert.equal(extras!.cssVars![0].name, '--wot-button-bg');
  assert.ok(extras?.demos?.length);
  assert.equal(extras!.demos![0].code, '<wd-button/>');

  // CLI 数据里没有 use-message：回退内置 md
  const useMessage = source.getDoc({ tag: 'use-message', docSource: 'use-message' }, 'v2');
  assert.ok(useMessage);
  assert.match(useMessage!.doc, /BUILTIN UseMessage/);
  assert.equal(source.getExtras({ tag: 'use-message', docSource: 'use-message' }), null);
});

test('preferBuiltinOnly：即使磁盘有 open-wot 数据也只用内置', () => {
  const extensionPath = makeExtension('v2', { button: '# BUILTIN Button' });
  const project = makeProjectWithData(
    { 'v2.json': { version: '2.5.1', components: [{ tag: 'wd-button', doc: '# OPENWOT Button' }] } },
    { v2: { '2.5': '2.5.1' } }
  );
  setWorkspace(project);

  const source = createDocSource({
    extensionPath,
    version: 'v2',
    builtinPackageVersion: '2.5.1',
    projectVersion: '2.5.1',
    preferBuiltinOnly: true,
  });

  assert.equal(source.kind, 'builtin');
  assert.match(source.getDoc({ tag: 'wd-button' }, 'v2')!.doc, /BUILTIN/);
});
