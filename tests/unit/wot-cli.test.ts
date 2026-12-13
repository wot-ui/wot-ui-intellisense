import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const {
  WOT_CLI,
  runWot,
  getCliVersion,
  supportsLibraryOption,
  clearLibrarySupportCache,
} = require('../../src/services/wot-cli');

test('WOT_CLI.listArgs：集中生成 list 参数（含/不含 --library、精确版本）', () => {
  assert.deepEqual(WOT_CLI.listArgs({ library: 'x', version: '2.5.1' }), [
    'list',
    '--format',
    'json',
    '--library',
    'x',
    '--version',
    '2.5.1',
  ]);
  assert.deepEqual(WOT_CLI.listArgs({ library: 'ui', includeLibrary: false }), [
    'list',
    '--format',
    'json',
  ]);
  // latest 显式传给 CLI（避免无参时混入告警文本）
  assert.deepEqual(WOT_CLI.listArgs({ library: 'ui', version: 'latest' }), [
    'list',
    '--format',
    'json',
    '--library',
    'ui',
    '--version',
    'latest',
  ]);
  // 非精确、非 latest 的版本不加 --version
  assert.deepEqual(WOT_CLI.listArgs({ library: 'ui', version: 'v2.5' }), [
    'list',
    '--format',
    'json',
    '--library',
    'ui',
  ]);
});

test('runWot：执行命令并捕获 stdout', async () => {
  // 脚本放在工作区内的 out-tests 下，避免子进程在受限环境里读取系统临时目录受限。
  const dir = fs.mkdtempSync(path.join(process.cwd(), 'out-tests', '.tmp-wot-run-'));
  const script = path.join(dir, 'hello.js');
  fs.writeFileSync(script, 'process.stdout.write("hello-wot")');
  const result = await runWot([script], {
    cwd: dir,
    command: process.execPath,
    timeoutMs: 5000,
  });
  assert.equal(result.code, 0);
  assert.equal(result.stdout, 'hello-wot');
});

test('getCliVersion：从 -V 输出解析版本，失败返回 null', async () => {
  const ok = await getCliVersion(process.cwd(), {
    command: `fake-getver-${Math.random()}`,
    runner: async () => ({ code: 0, stdout: '1.3.1\n', stderr: '' }),
  });
  assert.equal(ok, '1.3.1');

  const fail = await getCliVersion(process.cwd(), {
    command: `fake-getver-fail-${Math.random()}`,
    runner: async () => ({ code: 1, stdout: '', stderr: 'not found' }),
  });
  assert.equal(fail, null);
});

test('supportsLibraryOption：根据 list --help 判断是否支持 --library', async () => {
  const withLib = await supportsLibraryOption(process.cwd(), {
    command: `fake-with-lib-${Math.random()}`,
    runner: async () => ({
      code: 0,
      stdout: 'Options:\n  --format <f>\n  --library <ui|x>',
      stderr: '',
    }),
  });
  assert.equal(withLib, true);

  const withoutLib = await supportsLibraryOption(process.cwd(), {
    command: `fake-without-lib-${Math.random()}`,
    runner: async () => ({
      code: 0,
      stdout: 'Options:\n  --format <f>\n  --version <v>',
      stderr: '',
    }),
  });
  assert.equal(withoutLib, false);
});

test('WOT_CLI.doctorArgs：按组件库生成 doctor 参数（x 显式传 --library）', () => {
  assert.deepEqual(WOT_CLI.doctorArgs({ library: 'x' }), [
    'doctor',
    '--format',
    'json',
    '--library',
    'x',
  ]);
  assert.deepEqual(WOT_CLI.doctorArgs({ library: 'ui' }), [
    'doctor',
    '--format',
    'json',
    '--library',
    'ui',
  ]);
  // 未知组件库时不加 --library，交给 CLI 自动识别
  assert.deepEqual(WOT_CLI.doctorArgs(), ['doctor', '--format', 'json']);
});

test('supportsLibraryOption：CLI 版本变化时缓存失效并重新探测', async () => {
  const command = `fake-cache-${Math.random()}`;
  let calls = 0;
  let stdout = 'Options:\n  --format <f>';
  const runner = async () => {
    calls += 1;
    return { code: 0, stdout, stderr: '' };
  };

  // 旧版 CLI（不支持 --library）→ false
  assert.equal(await supportsLibraryOption(process.cwd(), { command, runner, cliVersion: '1.2.0' }), false);
  assert.equal(calls, 1);
  // 同版本命中缓存，不再执行
  assert.equal(await supportsLibraryOption(process.cwd(), { command, runner, cliVersion: '1.2.0' }), false);
  assert.equal(calls, 1);

  // 原地升级到支持 --library 的新版：版本变化应触发重新探测
  stdout = 'Options:\n  --library <ui|x>';
  assert.equal(await supportsLibraryOption(process.cwd(), { command, runner, cliVersion: '1.3.1' }), true);
  assert.equal(calls, 2);
});

test('clearLibrarySupportCache：清空后强制重新探测', async () => {
  const command = `fake-clear-${Math.random()}`;
  let calls = 0;
  const runner = async () => {
    calls += 1;
    return { code: 0, stdout: 'Options:\n  --library <ui|x>', stderr: '' };
  };
  assert.equal(await supportsLibraryOption(process.cwd(), { command, runner, cliVersion: '1.3.1' }), true);
  assert.equal(calls, 1);
  clearLibrarySupportCache();
  assert.equal(await supportsLibraryOption(process.cwd(), { command, runner, cliVersion: '1.3.1' }), true);
  assert.equal(calls, 2);
});
