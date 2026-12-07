import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { extractSummary } from '../../src/utils/markdown-summary';

const ROOT = path.resolve(__dirname, '../../../');

test('抽取首段简介，去掉 frontmatter/代码/容器/表格', () => {
  const markdown = [
    '---',
    'title: Button',
    'demoUrl: https://example.com',
    '---',
    '',
    '# Button 按钮',
    '',
    '按钮用于触发一个操作。',
    '',
    ':::tip 提示',
    '这里是提示内容',
    ':::',
    '',
    '```vue',
    '<wd-button />',
    '```',
    '',
    '| a | b |',
    '| --- | --- |',
  ].join('\n');

  assert.equal(extractSummary(markdown), '按钮用于触发一个操作。');
});

test('超长文本截断并追加省略号', () => {
  const summary = extractSummary('x'.repeat(300), 20);
  assert.equal(summary.length, 20);
  assert.ok(summary.endsWith('…'));
});

test('真实 v2 文档摘要干净且非空', () => {
  for (const file of ['button', 'action-sheet', 'form']) {
    const markdown = fs.readFileSync(path.join(ROOT, 'component', 'v2', `${file}.md`), 'utf-8');
    const summary = extractSummary(markdown);

    assert.ok(summary.length > 0, `${file} 摘要为空`);
    assert.ok(summary.length <= 160, `${file} 摘要过长`);
    assert.ok(!summary.includes('---'), `${file} 含 frontmatter`);
    assert.ok(!summary.includes(':::'), `${file} 含容器语法`);
    assert.ok(!summary.includes('```'), `${file} 含代码块`);
  }
});
