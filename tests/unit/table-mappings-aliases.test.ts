import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TableParser } from '../../src/services/parsers/TableParser';

test('Events：表头“事件名”可识别事件名', () => {
  const content = [
    '## Notify Events',
    '',
    '| 事件名 | 说明 | 参数 | 最低版本 |',
    '| --- | --- | --- | --- |',
    '| click | 点击 | event | - |',
  ].join('\n');

  const table = TableParser.parseTable(content, 'Events', 'notify');
  assert.ok(table);
  assert.equal(table!.type, 'events');
  assert.equal(table!.rows[0].name, 'click');
  assert.equal(table!.rows[0].parameters, 'event');
});

test('Events：表头“方法名”也能识别名称（文档里事件表头不固定）', () => {
  const content = [
    '## GridItem Events',
    '',
    '| 方法名 | 说明 | 参数 | 返回值 | 最低版本 |',
    '| --- | --- | --- | --- | --- |',
    '| itemclick | 点击事件 | event | - | - |',
  ].join('\n');

  const table = TableParser.parseTable(content, 'Events', 'grid-item');
  assert.ok(table);
  assert.equal(table!.type, 'events');
  assert.equal(table!.rows[0].name, 'itemclick');
});

test('Slots：表头“插槽名称”可识别名称', () => {
  const content = [
    '## Resize Slots',
    '',
    '| 插槽名称 | 说明 | 最低版本 |',
    '| --- | --- | --- |',
    '| default | 内容 | - |',
  ].join('\n');

  const table = TableParser.parseTable(content, 'Slots', 'resize');
  assert.ok(table);
  assert.equal(table!.type, 'slots');
  assert.equal(table!.rows[0].name, 'default');
});

test('### 级小节：能提取到表格（不被标题自身截断）', () => {
  const content = [
    '## Attributes',
    '',
    '| 参数 | 说明 | 类型 | 默认值 |',
    '| --- | --- | --- | --- |',
    '| model | 数据 | object | - |',
    '',
    '### FormItem Attributes',
    '',
    '| 参数 | 说明 | 类型 | 默认值 |',
    '| --- | --- | --- | --- |',
    '| prop | 字段名 | string | - |',
  ].join('\n');

  const table = TableParser.parseTable(content, 'Attributes', 'form-item');
  assert.ok(table);
  assert.equal(table!.rows[0].name, 'prop');
});
