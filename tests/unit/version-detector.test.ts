import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub } from '../helpers/vscode-stub';

const vscode = installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { WotUIVersionDetector } = require('../../src/services/detector/version-detector');

function makeDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wot-version-'));
}

test('从 package.json 识别 v2 及清除版本前缀', async () => {
  const dir = makeDir();
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ dependencies: { '@wot-ui/ui': '^2.5.1' } })
  );
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: dir } }];

  const detector = WotUIVersionDetector.getInstance();
  detector.clearCache();
  const info = await detector.getVersionInfo();

  assert.equal(info.version, 'v2');
  assert.equal(info.packageVersion, '2.5.1');
  assert.equal(info.packageName, '@wot-ui/ui');
});

test('从 uni_modules/wot-ui-x 识别 vx', async () => {
  const dir = makeDir();
  const moduleDir = path.join(dir, 'uni_modules', 'wot-ui-x');
  fs.mkdirSync(moduleDir, { recursive: true });
  fs.writeFileSync(path.join(moduleDir, 'package.json'), JSON.stringify({ name: 'wot-ui-x', version: '2.4.0' }));
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: dir } }];

  const detector = WotUIVersionDetector.getInstance();
  detector.clearCache();
  const info = await detector.getVersionInfo();

  assert.equal(info.version, 'vx');
  assert.equal(info.packageVersion, '2.4.0');
  assert.equal(info.packageName, 'wot-ui-x');
});

test('从 src/uni_modules/wot-ui-x 识别 vx', async () => {
  const dir = makeDir();
  const moduleDir = path.join(dir, 'src', 'uni_modules', 'wot-ui-x');
  fs.mkdirSync(moduleDir, { recursive: true });
  fs.writeFileSync(path.join(moduleDir, 'package.json'), JSON.stringify({ version: '2.4.1' }));
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: dir } }];

  const detector = WotUIVersionDetector.getInstance();
  detector.clearCache();
  const info = await detector.getVersionInfo();

  assert.equal(info.version, 'vx');
  assert.equal(info.packageVersion, '2.4.1');
});

test('识别不到时回退 v1/latest', async () => {
  const dir = makeDir();
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: dir } }];

  const detector = WotUIVersionDetector.getInstance();
  detector.clearCache();
  const info = await detector.getVersionInfo();

  assert.equal(info.version, 'v1');
  assert.equal(info.packageVersion, 'latest');
  assert.equal(info.packageName, 'wot-design-uni');
});

test('兜底不缓存：识别不到先回退 v1，之后能升级到 v2', async () => {
  const dir = makeDir();
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo' }));
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: dir } }];

  const detector = WotUIVersionDetector.getInstance();
  detector.clearCache();
  assert.equal((await detector.getVersionInfo()).version, 'v1');

  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ dependencies: { '@wot-ui/ui': '^2.5.1' } })
  );
  assert.equal((await detector.getVersionInfo()).version, 'v2');
});

test('detectWithRetry：全部失败返回 null，成功返回 v2', async () => {
  const dir = makeDir();
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: dir } }];

  const detector = WotUIVersionDetector.getInstance();
  detector.clearCache();
  assert.equal(await detector.detectWithRetry(2, 10), null);

  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ dependencies: { '@wot-ui/ui': '^2.5.1' } })
  );
  detector.clearCache();
  const info = await detector.detectWithRetry(2, 10);
  assert.ok(info);
  assert.equal(info!.version, 'v2');
});

test('hasAnyWotReference：区分依赖引用 / uni_modules / 无引用', () => {
  const detector = WotUIVersionDetector.getInstance();

  const empty = makeDir();
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: empty } }];
  assert.equal(detector.hasAnyWotReference(), false, '空目录应无引用');

  const withDep = makeDir();
  fs.writeFileSync(
    path.join(withDep, 'package.json'),
    JSON.stringify({ dependencies: { '@wot-ui/ui': '^2.5.1' } })
  );
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: withDep } }];
  assert.equal(detector.hasAnyWotReference(), true, '依赖引用应命中');

  const withUni = makeDir();
  const moduleDir = path.join(withUni, 'uni_modules', 'wot-ui-x');
  fs.mkdirSync(moduleDir, { recursive: true });
  fs.writeFileSync(path.join(moduleDir, 'package.json'), JSON.stringify({ name: 'wot-ui-x' }));
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: withUni } }];
  assert.equal(detector.hasAnyWotReference(), true, 'uni_modules 应命中');
});

test('monorepo：按文件向上解析到子包声明的依赖版本', () => {
  const root = makeDir();
  fs.mkdirSync(path.join(root, 'packages', 'app', 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*'] })
  );
  fs.writeFileSync(
    path.join(root, 'packages', 'app', 'package.json'),
    JSON.stringify({ name: 'app', dependencies: { '@wot-ui/ui': '^2.5.1' } })
  );
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: root } }];

  const detector = WotUIVersionDetector.getInstance();
  detector.clearCache();
  const info = detector.resolveVersionForPath(path.join(root, 'packages', 'app', 'src', 'App.vue'));
  assert.ok(info);
  assert.equal(info!.version, 'v2');
  assert.equal(info!.packageVersion, '2.5.1');
});

test('monorepo：优先读取就近 node_modules 的真实安装版本', () => {
  const root = makeDir();
  const appDir = path.join(root, 'packages', 'app');
  fs.mkdirSync(path.join(appDir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*'] })
  );
  fs.writeFileSync(
    path.join(appDir, 'package.json'),
    JSON.stringify({ name: 'app', dependencies: { '@wot-ui/ui': '^2.5.1' } })
  );
  const installedDir = path.join(appDir, 'node_modules', '@wot-ui', 'ui');
  fs.mkdirSync(installedDir, { recursive: true });
  fs.writeFileSync(
    path.join(installedDir, 'package.json'),
    JSON.stringify({ name: '@wot-ui/ui', version: '2.6.3' })
  );
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: root } }];

  const detector = WotUIVersionDetector.getInstance();
  detector.clearCache();
  const info = detector.resolveVersionForPath(path.join(appDir, 'src', 'App.vue'));
  assert.ok(info);
  assert.equal(info!.version, 'v2');
  assert.equal(info!.packageVersion, '2.6.3', '应读取 node_modules 中的真实版本，而非声明范围');
});

test('monorepo：非 Wot 文件向上解析返回 null', () => {
  const root = makeDir();
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'plain', dependencies: { vue: '^3.0.0' } })
  );
  vscode.workspace.workspaceFolders = [{ uri: { fsPath: root } }];

  const detector = WotUIVersionDetector.getInstance();
  detector.clearCache();
  assert.equal(detector.resolveVersionForPath(path.join(root, 'src', 'main.ts')), null);
});
