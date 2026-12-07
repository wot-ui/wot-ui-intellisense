import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TableParser } from '../../src/services/parsers/TableParser';

test('TableParser: 解析带组件名前缀的属性表（CRLF）', () => {
  const content = [
    '## Button Attributes',
    '',
    '| 参数 | 说明 | 类型 | 默认值 |',
    '| --- | --- | --- | --- |',
    '| type | 按钮类型 | string | primary |',
    ''
  ].join('\r\n');

  const table = TableParser.parseTable(content, 'Attributes', 'button');

  assert.ok(table);
  assert.equal(table!.type, 'props');
  assert.equal(table!.rows[0].name, 'type');
  assert.equal(table!.rows[0].default, 'primary');
});

test('TableParser: 解析带空格前缀的 Slots 表', () => {
  const content = [
    '## Sticky Box Slots',
    '',
    '| 名称 | 说明 |',
    '| --- | --- |',
    '| default | 内容 |'
  ].join('\n');

  const table = TableParser.parseTable(content, 'Slots', 'sticky-box');

  assert.ok(table);
  assert.equal(table!.type, 'slots');
  assert.equal(table!.rows[0].name, 'default');
});

test('TableParser: 识别 Events 表及参数列', () => {
  const content = [
    '## Events',
    '',
    '| 事件名称 | 说明 | 参数 |',
    '| --- | --- | --- |',
    '| click | 点击时触发 | event |'
  ].join('\n');

  const table = TableParser.parseTable(content, 'Events', 'button');

  assert.ok(table);
  assert.equal(table!.type, 'events');
  assert.equal(table!.rows[0].name, 'click');
  assert.equal(table!.rows[0].parameters, 'event');
});

test('TableParser: 通用标题优先于模糊匹配（避免误命中子组件）', () => {
  const content = [
    '## Attributes',
    '',
    '| 参数 | 说明 | 类型 | 默认值 |',
    '| --- | --- | --- | --- |',
    '| model | 表单数据 | object | - |',
    '',
    '### FormItem Attributes',
    '',
    '| 参数 | 说明 | 类型 | 默认值 |',
    '| --- | --- | --- | --- |',
    '| prop | 字段名 | string | - |'
  ].join('\n');

  const table = TableParser.parseTable(content, 'Attributes', 'form');

  assert.ok(table);
  assert.equal(table!.rows[0].name, 'model');
});
