import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { MarkdownParser } from '../../src/services/parsers/MarkdownParser';

const ROOT = path.resolve(__dirname, '../../../');

function parse(version: 'v1' | 'v2' | 'vx', file: string, docSource?: string) {
  const content = fs.readFileSync(path.join(ROOT, 'component', version, file), 'utf-8');
  const data = new MarkdownParser(version).parseComponent(content, file.replace(/\.md$/, ''), '0.0.0-test', docSource);
  assert.ok(data, `解析失败: ${version}/${file}`);
  return data!;
}

test('v2/action-sheet：解析多个 ## 数据结构', () => {
  const data = parse('v2', 'action-sheet.md');
  assert.ok((data.dataStructures?.length ?? 0) >= 2);
  const action = data.dataStructures!.find((item) => item.name.startsWith('Action'));
  assert.ok(action, '缺少 Action 数据结构');
  assert.ok(action!.fields.some((field) => field.name === 'name'));
  assert.ok(action!.fields.some((field) => field.name === 'description'));
});

test('v2/form：### 标题层级的数据结构也能解析', () => {
  const data = parse('v2', 'form.md');
  assert.ok((data.dataStructures?.length ?? 0) >= 1);
  assert.ok(data.dataStructures!.some((item) => item.name.includes('FormSchema')));
});

test('vx/action-sheet：docSource 模式同样解析数据结构', () => {
  const data = parse('vx', 'action-sheet.md', 'action-sheet');
  assert.ok((data.dataStructures?.length ?? 0) >= 2);
});

test('CRLF 文档的数据结构可解析', () => {
  const markdown = [
    '# X',
    '',
    '## Attributes',
    '',
    '| 参数 | 说明 | 类型 | 默认值 | 可选值 |',
    '| --- | --- | --- | --- | --- |',
    '| columns | 列配置 | array | [] | - |',
    '',
    '## columns 数据结构',
    '',
    '| 字段名 | 类型 | 说明 |',
    '| --- | --- | --- |',
    '| label | string | 标题 |',
  ].join('\r\n');

  const data = new MarkdownParser('v2').parseComponent(markdown, 'x', '1.0.0');
  assert.ok(data);
  assert.ok(data!.props!.some((prop) => prop.name === 'columns'));
  const structure = data!.dataStructures!.find((item) => item.name.includes('columns'));
  assert.ok(structure, '缺少 columns 数据结构');
  assert.ok(structure!.fields.some((field) => field.name === 'label'));
});
