import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub } from '../helpers/vscode-stub';

const vscode = installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { createDocSource, listSnapshotVersions, loadVersionSnapshot } = require('../../src/services/data/doc-source');

function tmp(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
}

/** 构造一个"扩展内置文档"目录：component/<version>/<name>.md */
function makeExtension(version: 'v1' | 'v2' | 'vx', docs: Record<string, string>): string {
  const extensionPath = tmp('wot-ext-');
  for (const [name, content] of Object.entries(docs)) {
    const file = path.join(extensionPath, 'component', version, `${name}.md`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return extensionPath;
}

/** 构造一个装了 @wot-ui/cli 的项目：node_modules/@wot-ui/cli/data/<files> */
function makeProjectWithData(
  files: Record<string, unknown>,
  versions: unknown
): string {
  const project = tmp('wot-proj-');
  const dataDir = path.join(project, 'node_modules', '@wot-ui', 'cli', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  writeJson(path.join(dataDir, 'versions.json'), versions);
  for (const [name, data] of Object.entries(files)) {
    writeJson(path.join(dataDir, name), data);
  }
  return project;
}

function setWorkspace(folder: string | null): void {
  vscode.workspace.workspaceFolders = folder ? [{ uri: { fsPath: folder } }] : [];
}

test('无 open-wot 数据时使用内置 md', () => {
  const extensionPath = makeExtension('v2', { button: '# BUILTIN Button\n\n内置按钮' });
  setWorkspace(tmp('wot-empty-'));

  const source = createDocSource({
    extensionPath,
    version: 'v2',
    builtinPackageVersion: '2.5.1',
    projectVersion: '2.5.1',
  });

  assert.equal(source.kind, 'builtin');
  assert.equal(source.dataVersion, '2.5.1');
  const doc = source.getDoc({ tag: 'wd-button' }, 'v2');
  assert.ok(doc);
  assert.match(doc!.doc, /BUILTIN/);
  assert.equal(doc!.docFile, 'button');
});

test('版本匹配时使用 open-wot 数据，缺失组件回退内置', () => {
  const extensionPath = makeExtension('v2', {
    button: '# BUILTIN Button',
    'use-message': '# BUILTIN UseMessage',
  });
  const project = makeProjectWithData(
    {
      'v2.json': {
        version: '2.5.1',
        components: [{ tag: 'wd-button', doc: '# OPENWOT Button' }],
      },
    },
    { v2: { '2.5': '2.5.1' } }
  );
  setWorkspace(project);

  const source = createDocSource({
    extensionPath,
    version: 'v2',
    builtinPackageVersion: '2.5.1',
    projectVersion: '2.5.1',
  });

  assert.equal(source.kind, 'openwot');
  assert.equal(source.dataVersion, '2.5.1');

  const button = source.getDoc({ tag: 'wd-button' }, 'v2');
  assert.ok(button);
  assert.match(button!.doc, /OPENWOT/);

  // open-wot 缺 use-message，应回退内置 md
  const useMessage = source.getDoc({ tag: 'use-message', docSource: 'use-message' }, 'v2');
  assert.ok(useMessage);
  assert.match(useMessage!.doc, /BUILTIN UseMessage/);
  assert.equal(useMessage!.docFile, 'use-message');
});

test('按项目版本选择精确快照（v2.4.0）', () => {
  const extensionPath = makeExtension('v2', { button: '# BUILTIN Button' });
  const project = makeProjectWithData(
    {
      'v2.json': {
        version: '2.5.1',
        components: [{ tag: 'wd-button', doc: '# OPENWOT LATEST Button' }],
      },
      'v2.4.0.json': {
        version: '2.4.0',
        components: [{ tag: 'wd-button', doc: '# OPENWOT 2.4.0 Button' }],
      },
    },
    { v2: { '2.4': '2.4.0', '2.5': '2.5.1' } }
  );
  setWorkspace(project);

  const source = createDocSource({
    extensionPath,
    version: 'v2',
    builtinPackageVersion: '2.5.1',
    projectVersion: '2.4.0',
  });

  assert.equal(source.kind, 'openwot');
  assert.equal(source.dataVersion, '2.4.0');
  assert.match(source.getDoc({ tag: 'wd-button' }, 'v2')!.doc, /2\.4\.0/);
});

test('open-wot 数据比内置旧时使用内置', () => {
  const extensionPath = makeExtension('v2', { button: '# BUILTIN Button' });
  const project = makeProjectWithData(
    {
      'v2.json': {
        version: '2.3.2',
        components: [{ tag: 'wd-button', doc: '# OPENWOT OLD Button' }],
      },
    },
    { v2: { '2.3': '2.3.2' } }
  );
  setWorkspace(project);

  const source = createDocSource({
    extensionPath,
    version: 'v2',
    builtinPackageVersion: '2.5.1',
    projectVersion: '2.5.1',
  });

  assert.equal(source.kind, 'builtin');
  assert.match(source.getDoc({ tag: 'wd-button' }, 'v2')!.doc, /BUILTIN/);
});

test('v1 始终使用内置（open-wot 无 v1 数据）', () => {
  const extensionPath = makeExtension('v1', { button: '# BUILTIN V1 Button' });
  const project = makeProjectWithData({}, { v2: { '2.5': '2.5.1' } });
  setWorkspace(project);

  const source = createDocSource({
    extensionPath,
    version: 'v1',
    builtinPackageVersion: '1.14.0',
    projectVersion: '1.14.0',
  });

  assert.equal(source.kind, 'builtin');
  assert.equal(source.dataVersion, '1.14.0');
});

test('vx：项目 2.5.1 用 open-wot，项目 2.4.0 用内置', () => {
  const extensionPath = makeExtension('vx', { button: '# BUILTIN X Button' });
  const project = makeProjectWithData(
    {
      'x.json': {
        version: '2.5.1',
        components: [{ tag: 'wd-button', doc: '# OPENWOT X Button' }],
      },
    },
    { x: { '2.5': '2.5.1' } }
  );
  setWorkspace(project);

  const modern = createDocSource({
    extensionPath,
    version: 'vx',
    builtinPackageVersion: '2.4.0',
    projectVersion: '2.5.1',
  });
  assert.equal(modern.kind, 'openwot');
  assert.match(modern.getDoc({ tag: 'wd-button', docSource: 'button' }, 'vx')!.doc, /OPENWOT X/);

  const legacy = createDocSource({
    extensionPath,
    version: 'vx',
    builtinPackageVersion: '2.4.0',
    projectVersion: '2.4.0',
  });
  assert.equal(legacy.kind, 'builtin');
  assert.match(legacy.getDoc({ tag: 'wd-button', docSource: 'button' }, 'vx')!.doc, /BUILTIN X/);
});

test('open-wot 结构化 cssVars / demos 通过 getExtras 暴露', () => {
  const extensionPath = makeExtension('v2', { button: '# BUILTIN Button' });
  const project = makeProjectWithData(
    {
      'v2.json': {
        version: '2.5.1',
        components: [
          {
            tag: 'wd-button',
            doc: '# OPENWOT Button',
            cssVars: [{ name: '--wot-button-bg', defaultValue: 'red', description: '背景' }],
            demos: [{ name: 'demo-1', title: '类型', description: '类型', code: '<wd-button />' }],
          },
        ],
      },
    },
    { v2: { '2.5': '2.5.1' } }
  );
  setWorkspace(project);

  const source = createDocSource({
    extensionPath,
    version: 'v2',
    builtinPackageVersion: '2.5.1',
    projectVersion: '2.5.1',
  });
  const extras = source.getExtras({ tag: 'wd-button' });
  assert.ok(extras?.cssVars?.length);
  assert.equal(extras!.cssVars![0].name, '--wot-button-bg');
  assert.ok(extras?.demos?.length);
  assert.equal(extras!.demos![0].code, '<wd-button />');

  setWorkspace(tmp('wot-empty-extras-'));
  const builtin = createDocSource({
    extensionPath,
    version: 'v2',
    builtinPackageVersion: '2.5.1',
    projectVersion: '2.5.1',
  });
  assert.equal(builtin.getExtras({ tag: 'wd-button' }), null);
});

test('listSnapshotVersions / loadVersionSnapshot：列出并读取多版本快照', () => {
  const project = makeProjectWithData(
    {
      'v2.4.0.json': {
        version: '2.4.0',
        components: [{ tag: 'wd-button', props: [{ name: 'type', type: 'string', description: '' }] }],
      },
      'v2.5.1.json': {
        version: '2.5.1',
        components: [
          {
            tag: 'wd-button',
            props: [
              { name: 'type', type: 'string', description: '' },
              { name: 'round', type: 'boolean', description: '' },
            ],
          },
        ],
      },
    },
    { v2: { '2.4': '2.4.0', '2.5': '2.5.1' } }
  );
  setWorkspace(project);

  assert.deepEqual(listSnapshotVersions('v2'), ['2.4.0', '2.5.1']);
  const snapshot = loadVersionSnapshot('v2', '2.5.1');
  assert.ok(snapshot);
  assert.equal(snapshot.get('wd-button').props.length, 2);
});
