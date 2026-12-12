import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const {
  parseListOutput,
  buildCliDataset,
  runWotCommand,
  loadCliDataset,
  supportsLibraryOption,
} = require('../../src/services/data/cli-source');

function tmp(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('parseListOutput：映射 doc / cssVars / demos，并按 tag 去重', () => {
  const stdout = JSON.stringify({
    components: [
      {
        tag: 'wd-button',
        name: 'Button',
        doc: '# CLI Button',
        cssVars: [{ name: '--wot-button-bg', defaultValue: 'red', description: '背景' }],
        demos: [{ name: 'd1', title: '基础', description: '', code: '<wd-button/>' }],
      },
      { tag: 'wd-button', name: 'Button', doc: 'duplicate' },
      { tag: 'wd-cell', name: 'Cell' },
      { name: 'NoTag' },
    ],
  });
  const list = parseListOutput(stdout);
  assert.ok(list);
  assert.equal(list.length, 2);
  const button = list.find((item: { tag: string }) => item.tag === 'wd-button');
  assert.match(button.doc, /CLI Button/);
  assert.equal(button.cssVars[0].name, '--wot-button-bg');
  assert.equal(button.cssVars[0].defaultValue, 'red');
  assert.equal(button.demos[0].code, '<wd-button/>');
  const cell = list.find((item: { tag: string }) => item.tag === 'wd-cell');
  assert.equal(cell.doc, undefined);
  assert.equal(cell.cssVars, undefined);
});

test('parseListOutput：非法输入返回 null', () => {
  assert.equal(parseListOutput('not json'), null);
  assert.equal(parseListOutput('{}'), null);
  assert.equal(parseListOutput(JSON.stringify({ components: 'nope' })), null);
});

test('buildCliDataset：生成签名并按 tag 建索引', () => {
  const dataset = buildCliDataset(
    [{ tag: 'wd-a' }, { tag: 'wd-b' }],
    { version: '2.5.1', cliVersion: '1.3.1', library: 'ui' }
  );
  assert.equal(dataset.kind, 'cli');
  assert.equal(dataset.version, '2.5.1');
  assert.equal(dataset.byTag.size, 2);
  assert.match(dataset.signature, /cli:ui:2\.5\.1:1\.3\.1:2/);
});

test('runWotCommand：执行命令并捕获 stdout', async () => {
  // 注：脚本放在工作区内的 out-tests 下，避免子进程在受限环境里读取系统临时目录受限。
  const dir = fs.mkdtempSync(path.join(process.cwd(), 'out-tests', '.tmp-cli-run-'));
  const script = path.join(dir, 'hello.js');
  fs.writeFileSync(
    script,
    'process.stdout.write(JSON.stringify({ components: [{ tag: "wd-x" }] }))'
  );
  const result = await runWotCommand([script], {
    cwd: dir,
    command: process.execPath,
    timeoutMs: 5000,
  });
  assert.equal(result.code, 0);
  const parsed = parseListOutput(result.stdout);
  assert.ok(parsed);
  assert.equal(parsed[0].tag, 'wd-x');
});

test('loadCliDataset：命令不可用时静默返回 null', async () => {
  const dir = tmp('wot-cli-none-');
  const dataset = await loadCliDataset({
    cwd: dir,
    library: 'ui',
    command: 'definitely-not-a-real-wot-cli-xyz',
    timeoutMs: 2000,
  });
  assert.equal(dataset, null);
});

test('loadCliDataset：旧版 CLI 不支持 --library 时，v2 去掉该参数重试成功', async () => {
  const calls: string[] = [];
  const runner = async (args: string[]) => {
    calls.push(args.join(' '));
    if (args.includes('--library')) {
      return { code: 126, stdout: '', stderr: "error: unknown option '--library'" };
    }
    return {
      code: 0,
      stdout: JSON.stringify({ components: [{ tag: 'wd-button' }] }),
      stderr: '',
    };
  };
  const dataset = await loadCliDataset({
    cwd: process.cwd(),
    library: 'ui',
    projectVersion: '2.5.1',
    cliVersion: '1.1.0',
    runner,
  });
  assert.ok(dataset);
  assert.equal(dataset!.byTag.size, 1);
  assert.equal(calls.length, 2, '应先带 --library 失败，再去掉重试');
  assert.ok(!calls[1].includes('--library'), '第二次调用不应带 --library');
});

test('loadCliDataset：旧版 CLI 不支持 --library 时，X 直接返回 null（不误用经典数据）', async () => {
  const runner = async () => ({
    code: 126,
    stdout: '',
    stderr: "error: unknown option '--library'",
  });
  const dataset = await loadCliDataset({
    cwd: process.cwd(),
    library: 'x',
    projectVersion: '2.5.1',
    runner,
  });
  assert.equal(dataset, null);
});

test('supportsLibraryOption：根据 list --help 判断是否支持 --library', async () => {
  const withLib = await supportsLibraryOption(process.cwd(), {
    command: `fake-with-lib-${Math.random()}`,
    runner: async () => ({ code: 0, stdout: 'Options:\n  --format <f>\n  --library <ui|x>', stderr: '' }),
  });
  assert.equal(withLib, true);

  const withoutLib = await supportsLibraryOption(process.cwd(), {
    command: `fake-without-lib-${Math.random()}`,
    runner: async () => ({ code: 0, stdout: 'Options:\n  --format <f>\n  --version <v>', stderr: '' }),
  });
  assert.equal(withoutLib, false);
});
