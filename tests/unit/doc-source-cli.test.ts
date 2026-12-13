import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { createDocSource, resolveComponentsForDataset } = require('../../src/services/data/doc-source');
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

test('外部 CLI 数据源优先：doc / cssVars / demos，缺组件回退内置', () => {
  const extensionPath = makeExtension('v2', {
    button: '# BUILTIN Button',
    'use-message': '# BUILTIN UseMessage',
  });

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

  // hooks（use-*）不在 CLI 数据里：显式 isHook 时回退内置 md
  const hook = source.getDoc({ tag: 'use-message', docSource: 'use-message', isHook: true }, 'v2');
  assert.ok(hook);
  assert.match(hook!.doc, /BUILTIN UseMessage/);

  // 普通组件在该版本数据集中不存在 → null（不再静默回退内置）
  assert.equal(source.getDoc({ tag: 'wd-bar-code', docSource: 'bar-code' }, 'v2'), null);
});

test('preferBuiltinOnly：即使传入 CLI 数据集也强制内置', () => {
  const extensionPath = makeExtension('v2', { button: '# BUILTIN Button' });
  const dataset = buildCliDataset(
    [{ tag: 'wd-button', doc: '# CLI Button' }],
    { version: '2.5.1', cliVersion: '1.3.1', library: 'ui' }
  );

  const source = createDocSource({
    extensionPath,
    version: 'v2',
    builtinPackageVersion: '2.5.1',
    projectVersion: '2.5.1',
    externalDataset: dataset,
    preferBuiltinOnly: true,
  });

  assert.equal(source.kind, 'builtin');
  assert.match(source.getDoc({ tag: 'wd-button' }, 'v2')!.doc, /BUILTIN/);
});

test('resolveComponentsForDataset：按数据集裁剪组件、保留 hooks、补入新组件', () => {
  const base = [
    { tag: 'wd-button' },
    { tag: 'wd-col', docSource: 'layout' },
    { tag: 'wd-bar-code', docSource: 'bar-code' },
    { tag: 'use-message', isHook: true },
  ];
  // 模拟旧版本数据集：有 button / layout，没有 bar-code，另有映射未收录的新组件。
  const dataset = buildCliDataset(
    [
      { tag: 'wd-button', doc: '# Button' },
      { tag: 'wd-layout', doc: '# Layout' },
      { tag: 'wd-new-thing', doc: '# New' },
    ],
    { version: '2.0.0', cliVersion: '1.3.1', library: 'ui' }
  );

  const result = resolveComponentsForDataset(base, dataset) as Array<{
    tag: string;
    docSource?: string;
    isHook?: boolean;
  }>;
  const tags = result.map((item) => item.tag);

  assert.ok(tags.includes('wd-button'), '数据集存在的组件应保留');
  assert.ok(tags.includes('wd-col'), 'docSource 别名（wd-col→layout）应保留');
  assert.ok(tags.includes('use-message'), 'hooks 应始终保留');
  assert.ok(!tags.includes('wd-bar-code'), '该版本不存在的组件应被裁剪');

  const added = result.find((item) => item.tag === 'wd-new-thing');
  assert.ok(added, '数据集里映射未收录的新组件应补入');
  assert.equal(added!.docSource, 'new-thing');
  assert.equal(added!.isHook, false);
});

test('resolveComponentsForDataset：无 doc 的内部组件既不补入也不保留', () => {
  const base = [
    { tag: 'wd-button' },
    { tag: 'wd-internal', docSource: 'internal' },
  ];
  // 模拟 X 数据集：wd-portal-host 是没有独立文档的内部宿主组件。
  const dataset = buildCliDataset(
    [
      { tag: 'wd-button', doc: '# Button' },
      { tag: 'wd-portal-host' }, // 无 doc
      { tag: 'wd-internal' }, // 无 doc，但 base 里有映射
    ],
    { version: '2.5.1', cliVersion: '1.3.1', library: 'x' }
  );

  const result = resolveComponentsForDataset(base, dataset) as Array<{ tag: string }>;
  const tags = result.map((item) => item.tag);

  assert.ok(tags.includes('wd-button'), '有 doc 的组件应保留');
  assert.ok(!tags.includes('wd-portal-host'), '无 doc 的新组件不应补入');
  assert.ok(!tags.includes('wd-internal'), '无 doc 的已映射组件不应保留');
});
