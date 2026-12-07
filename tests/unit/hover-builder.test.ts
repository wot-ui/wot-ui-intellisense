import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installVscodeStub } from '../helpers/vscode-stub';

installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { HoverBuilder } = require('../../src/utils/hover-builder');

test('HoverBuilder：标题/类型/可选值/默认值链式输出', () => {
  const markdown = new HoverBuilder('button', 'v2')
    .addComponentTitle()
    .addPropType('string')
    .addValues(['primary', 'success'])
    .addDefaultValue('primary')
    .getMarkdown().value as string;

  assert.match(markdown, /WOT UI/);
  assert.match(markdown, /v2/);
  assert.match(markdown, /组件/);
  assert.match(markdown, /类型/);
  assert.match(markdown, /primary/);
  assert.match(markdown, /默认值/);
});

test('HoverBuilder.addComponentTitle：按类型标签渲染标题，vx 显示为 X', () => {
  const markdown = new HoverBuilder('button', 'vx')
    .addComponentTitle('属性')
    .getMarkdown().value as string;

  assert.match(markdown, /!\[Wot UI\]\(public\/logo-20\.png\)/);
  assert.match(markdown, /\*\*WOT UI\*\*/);
  assert.match(markdown, /`X`/);
  assert.match(markdown, /· 属性/);
});

test('HoverBuilder：空内容 build 返回 null', () => {
  assert.equal(new HoverBuilder('button', 'v2').build(), null);
});

test('HoverBuilder.addItem：按字段顺序渲染属性', () => {
  const markdown = new HoverBuilder('button', 'v2')
    .addItem(
      { name: 'type', description: '按钮类型', type: 'enum', values: ['primary', 'success'], default: 'primary' },
      'prop'
    )
    .getMarkdown().value as string;

  assert.match(markdown, /type/);
  assert.match(markdown, /按钮类型/);
  assert.match(markdown, /enum/);
  assert.ok(markdown.indexOf('描述') < markdown.indexOf('类型'));
});

test('HoverBuilder.addDataStructure：输出字段表格', () => {
  const markdown = new HoverBuilder('table', 'v2')
    .addDataStructure({ name: 'columns 数据结构', fields: [{ name: 'label', type: 'string', description: '标题' }] })
    .getMarkdown().value as string;

  assert.match(markdown, /columns 数据结构/);
  assert.match(markdown, /\| 字段名 \| 类型 \| 说明 \|/);
  assert.match(markdown, /label/);
});

test('HoverBuilder.addDocLinks：同时输出查看详情文档与在线文档', () => {
  const markdown = new HoverBuilder('button', 'v2')
    .addComponentTitle('事件')
    .addDocLinks('button', 'https://example.com/doc')
    .getMarkdown().value as string;

  assert.match(markdown, /查看详情文档/);
  assert.match(markdown, /在线文档/);
  assert.match(markdown, /command:wot-ui-intellisense\.showComponentDoc\?/);
  assert.match(markdown, /https:\/\/example\.com\/doc/);
});
