import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub } from '../helpers/vscode-stub';

const vscode = installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { findInstalledCli, findInstalledCliVersion, isNewerVersion } = require('../../src/services/update-check');

function tmp(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeCliPackage(projectDir: string, version: string): void {
  const pkgPath = path.join(projectDir, 'node_modules', '@wot-ui', 'cli', 'package.json');
  fs.mkdirSync(path.dirname(pkgPath), { recursive: true });
  fs.writeFileSync(pkgPath, JSON.stringify({ name: '@wot-ui/cli', version }));
}

test('isNewerVersion：正确比较版本（含预发布）', () => {
  assert.equal(isNewerVersion('1.2.0', '1.1.0'), true);
  assert.equal(isNewerVersion('1.1.0', '1.1.0'), false);
  assert.equal(isNewerVersion('1.0.0', '1.1.0'), false);
  assert.equal(isNewerVersion('2.0.0', '2.0.0-beta.1'), true, '正式版应新于同号预发布');
  assert.equal(isNewerVersion('1.0.0', 'not-semver'), false, '无法解析时不提示');
});

test('findInstalledCliVersion：从项目 node_modules 识别', () => {
  const project = tmp('wot-cli-');
  writeCliPackage(project, '1.3.0');
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: project } }];

  assert.equal(findInstalledCliVersion(), '1.3.0');
});

test('findInstalledCli：返回版本与 package.json 路径', () => {
  const project = tmp('wot-cli-desc-');
  writeCliPackage(project, '1.3.1');
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: project } }];

  const info = findInstalledCli();
  assert.ok(info);
  assert.equal(info!.version, '1.3.1');
  assert.match(info!.path, /@wot-ui[\\/]cli[\\/]package\.json$/);
});

test('findInstalledCliVersion：monorepo 向上查找命中根 node_modules', () => {
  const root = tmp('wot-cli-mono-');
  writeCliPackage(root, '1.4.0');
  const sub = path.join(root, 'packages', 'app');
  fs.mkdirSync(sub, { recursive: true });
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: sub } }];

  assert.equal(findInstalledCliVersion(), '1.4.0');
});

test('findInstalledCliVersion：未安装时返回 null', () => {
  const savedAppData = process.env.APPDATA;
  const savedLocalAppData = process.env.LOCALAPPDATA;
  process.env.APPDATA = tmp('wot-empty-appdata-');
  process.env.LOCALAPPDATA = tmp('wot-empty-localappdata-');
  try {
    const project = tmp('wot-no-cli-');
    fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ dependencies: { '@wot-ui/ui': '^2.5.1' } }));
    vscode.workspace.workspaceFolders = [{ uri: { fsPath: project } }];

    assert.equal(findInstalledCliVersion(), null);
  } finally {
    if (savedAppData === undefined) {
      delete process.env.APPDATA;
    } else {
      process.env.APPDATA = savedAppData;
    }
    if (savedLocalAppData === undefined) {
      delete process.env.LOCALAPPDATA;
    } else {
      process.env.LOCALAPPDATA = savedLocalAppData;
    }
  }
});

test('findInstalledCli：识别 Volta 全局安装（tools/image/packages）', () => {
  const savedAppData = process.env.APPDATA;
  const savedLocalAppData = process.env.LOCALAPPDATA;
  const local = tmp('wot-volta-local-');
  process.env.APPDATA = tmp('wot-volta-appdata-');
  process.env.LOCALAPPDATA = local;
  try {
    const pkgPath = path.join(
      local,
      'Volta',
      'tools',
      'image',
      'packages',
      '@wot-ui',
      'cli',
      'package.json'
    );
    fs.mkdirSync(path.dirname(pkgPath), { recursive: true });
    fs.writeFileSync(pkgPath, JSON.stringify({ name: '@wot-ui/cli', version: '1.3.1' }));
    vscode.workspace.workspaceFolders = [{ uri: { fsPath: tmp('wot-volta-ws-') } }];

    const info = findInstalledCli();
    assert.ok(info);
    assert.equal(info!.version, '1.3.1');
    assert.match(info!.path, /Volta[\\/]tools[\\/]image[\\/]packages/);
  } finally {
    if (savedAppData === undefined) {
      delete process.env.APPDATA;
    } else {
      process.env.APPDATA = savedAppData;
    }
    if (savedLocalAppData === undefined) {
      delete process.env.LOCALAPPDATA;
    } else {
      process.env.LOCALAPPDATA = savedLocalAppData;
    }
  }
});
