import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const {
  parseListOutput,
  buildCliDataset,
  loadCliDataset,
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

test('loadCliDataset：精确版本数据缺失时回退 latest，并标注版本 latest', async () => {
  const calls: string[] = [];
  const runner = async (args: string[]) => {
    calls.push(args.join(' '));
    if (args.includes('2.9.9')) {
      return { code: 126, stdout: '', stderr: 'Data file not found for v2.9.9' };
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
    projectVersion: '2.9.9',
    cliVersion: '1.3.1',
    runner,
  });
  assert.ok(dataset);
  assert.equal(dataset!.version, 'latest', '精确版本不可用时数据版本应标注为 latest');
  assert.equal(calls.length, 2, '应先请求精确版本失败，再回退 latest');
  assert.ok(calls[0].includes('--version 2.9.9'), '首次应请求精确版本');
  assert.ok(calls[1].includes('--version latest'), '回退应显式请求 latest');
});

test('loadCliDataset：非精确版本直接用 latest（单次调用）', async () => {
  const calls: string[] = [];
  const runner = async (args: string[]) => {
    calls.push(args.join(' '));
    return {
      code: 0,
      stdout: JSON.stringify({ components: [{ tag: 'wd-button' }] }),
      stderr: '',
    };
  };
  const dataset = await loadCliDataset({
    cwd: process.cwd(),
    library: 'ui',
    projectVersion: '^2.0.0',
    cliVersion: '1.3.1',
    runner,
  });
  assert.ok(dataset);
  assert.equal(dataset!.version, 'latest');
  assert.equal(calls.length, 1, '非精确版本不应先请求原值');
  assert.ok(calls[0].includes('--version latest'));
});

