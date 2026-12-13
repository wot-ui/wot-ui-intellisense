import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { createDocSource } = require('../../src/services/data/doc-source');

function tmp(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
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

test('无外部数据时使用内置 md', () => {
  const extensionPath = makeExtension('v2', { button: '# BUILTIN Button\n\n内置按钮' });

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
  // 内置数据没有结构化 cssVars / demos
  assert.equal(source.getExtras({ tag: 'wd-button' }), null);
});

test('v1 始终使用内置', () => {
  const extensionPath = makeExtension('v1', { button: '# BUILTIN V1 Button' });

  const source = createDocSource({
    extensionPath,
    version: 'v1',
    builtinPackageVersion: '1.14.0',
    projectVersion: '1.14.0',
  });

  assert.equal(source.kind, 'builtin');
  assert.equal(source.dataVersion, '1.14.0');
  assert.match(source.getDoc({ tag: 'wd-button' }, 'v1')!.doc, /BUILTIN V1/);
});

test('内置缺失组件返回 null', () => {
  const extensionPath = makeExtension('v2', { button: '# BUILTIN Button' });

  const source = createDocSource({
    extensionPath,
    version: 'v2',
    builtinPackageVersion: '2.5.1',
  });

  assert.equal(source.getDoc({ tag: 'wd-not-exist' }, 'v2'), null);
});
