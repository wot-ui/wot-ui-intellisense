import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { MarkdownParser } from '../../src/services/parsers/MarkdownParser';

const ROOT = path.resolve(__dirname, '../../../');

function parse(version: 'v1' | 'v2' | 'vx', file: string, docSource?: string) {
  const content = fs.readFileSync(path.join(ROOT, 'component', version, file), 'utf-8');
  const componentName = file.replace(/\.md$/, '');
  const data = new MarkdownParser(version).parseComponent(content, componentName, '0.0.0-test', docSource);
  assert.ok(data, `解析失败: ${version}/${file}`);
  return data!;
}

test('v2/button: 属性/事件/插槽可解析，枚举与默认值正确', () => {
  const data = parse('v2', 'button.md');
  const typeProp = data.props!.find((p) => p.name === 'type');

  assert.ok(data.props!.length >= 20);
  assert.ok(data.events!.length >= 1);
  assert.ok((data.slots?.length ?? 0) >= 1);
  assert.ok(typeProp);
  assert.ok(typeProp!.values!.includes('primary'));
  assert.equal(typeProp!.default, 'primary');
});

test('vx/button: 可解析（uni-app x 文档结构）', () => {
  const data = parse('vx', 'button.md', 'button');

  assert.ok(data.props!.length >= 20);
  assert.ok(data.props!.some((p) => p.name === 'variant'));
  assert.ok(data.events!.some((e) => e.name === 'click'));
  assert.ok((data.slots?.length ?? 0) >= 1);
});

test('vx/form: docSource 模式能解析父级属性', () => {
  const data = parse('vx', 'form.md', 'form');

  assert.ok(data.props!.length >= 10);
  assert.ok(data.props!.some((p) => p.name === 'model'));
});

test('vx/sticky-box: 带空格前缀文档可匹配到 Slots', () => {
  const data = parse('vx', 'sticky.md', 'sticky-box');

  assert.ok((data.slots?.length ?? 0) >= 1);
});

test('vx/table-column: 子组件前缀文档可解析', () => {
  const data = parse('vx', 'table.md', 'table-column');

  assert.ok(data.props!.length >= 5);
});

test('v1/button: 老版本文档仍可解析', () => {
  const data = parse('v1', 'button.md');

  assert.ok(data.props!.length >= 10);
  assert.ok(data.events!.length >= 1);
});

test('v2/rich-text 与 vx/rich-text 均可解析', () => {
  const v2 = parse('v2', 'rich-text.md');
  const vx = parse('vx', 'rich-text.md', 'rich-text');

  assert.ok(v2.props!.length >= 1);
  assert.ok(vx.props!.length >= 1);
});

test('v2/button: documentation 为摘要而非整篇 markdown', () => {
  const data = parse('v2', 'button.md');

  assert.ok(data.documentation.length > 0);
  assert.ok(data.documentation.length < 300);
  assert.ok(!data.documentation.includes('```'));
  assert.ok(!data.documentation.includes('\n#'));
});

test('v2/form: disabled 不应解析出伪枚举值，且 type 已去反引号', () => {
  const data = parse('v2', 'form.md');
  const disabled = data.props!.find((prop) => prop.name === 'disabled');

  assert.ok(disabled, '缺少 disabled 属性');
  assert.equal(disabled!.type, 'boolean');
  assert.equal(disabled!.values, undefined);
});
