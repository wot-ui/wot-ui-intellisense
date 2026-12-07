import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { MarkdownParser } from '../../src/services/parsers/MarkdownParser';

const ROOT = path.resolve(__dirname, '../../../');

test('v2/use-toast: Hook 的方法与参数可解析', () => {
  const content = fs.readFileSync(path.join(ROOT, 'component', 'v2', 'use-toast.md'), 'utf-8');
  const data = new MarkdownParser('v2').parseComponent(content, 'use-toast', '0.0.0-test', 'use-toast');
  assert.ok(data);

  assert.ok(data!.hookInfo);
  assert.ok(data!.hookInfo!.methods.length >= 1);
  assert.ok(data!.hookInfo!.options.length >= 1);
  assert.ok(data!.hookInfo!.parameterSchemas && Object.keys(data!.hookInfo!.parameterSchemas).length >= 1);
});

test('vx: 不包含 use-* Hook 文档', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'component', 'vx', 'use-toast.md')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'component', 'vx', 'use-message.md')), false);
});
