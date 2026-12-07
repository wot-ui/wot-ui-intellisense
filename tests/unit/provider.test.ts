import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub, FakeDocument } from '../helpers/vscode-stub';

const vscode = installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ComponentCacheManager } = require('../../src/services/cache/cache-manager');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { WotUIVersionDetector } = require('../../src/services/detector/version-detector');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { WotUIProvider } = require('../../src/providers/wot-ui-provider');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ExtensionState } = require('../../src/services/state');

const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'wot-provider-ws-'));
fs.writeFileSync(
  path.join(workspacePath, 'package.json'),
  JSON.stringify({ dependencies: { '@wot-ui/ui': '^2.5.1' } })
);
vscode.workspace.workspaceFolders = [{ uri: { fsPath: workspacePath } }];

const extensionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'wot-provider-ext-'));
const cacheManager = ComponentCacheManager.getInstance({ extensionPath });
const provider = new WotUIProvider({ extensionPath });

function labelOf(item: any): string {
  return typeof item.label === 'object' ? item.label.label : item.label;
}

async function seed() {
  await cacheManager.saveComponentData('v2', 'button', {
    name: 'button',
    version: 'v2',
    packageVersion: '2.5.1',
    props: [
      { name: 'type', type: 'enum', values: ['primary', 'success'], description: '按钮类型', default: 'primary' },
      { name: 'disabled', type: 'boolean', description: '是否禁用' },
    ],
    events: [{ name: 'click', description: '点击事件' }],
    externalClasses: [{ name: 'custom-class', description: '自定义样式类' }],
    documentation: '按钮组件',
    lastUpdated: 0,
  });
  await cacheManager.saveComponentData('v2', 'card', {
    name: 'card',
    version: 'v2',
    documentation: '卡片组件',
    props: [{ name: 'title', type: 'string', description: '标题' }],
    events: [],
    externalClasses: [],
    slots: [
      { name: 'header', description: '头部插槽' },
      { name: 'default', description: '默认插槽' },
      { name: 'footer', description: '底部插槽' },
    ],
    methods: [{ name: 'open', description: '打开卡片', parameters: '-', returnType: 'void', version: '' }],
    lastUpdated: 0,
  });
  await cacheManager.saveComponentData('v2', 'use-toast', {
    name: 'use-toast',
    version: 'v2',
    documentation: 'toast hook',
    props: [],
    events: [],
    hookInfo: {
      options: [{ name: 'zIndex', type: 'number', description: '层级' }],
      methods: [{ name: 'show', description: '显示提示', parameters: 'options', returnType: 'void' }],
    },
    lastUpdated: 0,
  });
  WotUIVersionDetector.getInstance().clearCache();
}

test('标签补全不包含 Hook（不应出现 wd-use-toast）', async () => {
  await seed();
  const document = new FakeDocument('<wd-');
  const items = await provider.provideCompletionItems(document, new vscode.Position(0, 4));
  const labels = items.map(labelOf);

  assert.ok(labels.includes('wd-button'));
  assert.ok(!labels.includes('wd-use-toast'));
});

test('属性补全：枚举生成选择片段，布尔生成 true/false', async () => {
  await seed();
  const document = new FakeDocument('<wd-button ');
  const items = await provider.provideCompletionItems(document, new vscode.Position(0, 11));

  const typeItem = items.find((item: any) => labelOf(item) === 'type');
  assert.ok(typeItem, '缺少 type 补全');
  assert.match(typeItem.insertText.value, /type="\$\{1\|primary,success\|\}"/);

  const disabledItem = items.find((item: any) => labelOf(item) === 'disabled');
  assert.ok(disabledItem, '缺少 disabled 补全');
  assert.match(disabledItem.insertText.value, /true,false/);

  const clickItem = items.find((item: any) => labelOf(item) === '@click');
  assert.ok(clickItem, '缺少 @click 事件补全');
});

test('属性补全：引号内 / 已闭合引号后不误触发', async () => {
  await seed();

  const insideValue = new FakeDocument('<wd-button type="');
  const inside = await provider.provideCompletionItems(
    insideValue,
    new vscode.Position(0, insideValue.lineAt(0).text.length)
  );
  assert.deepEqual(inside, [], '引号内不应提示属性');

  const afterValue = new FakeDocument('<wd-button type="primary"');
  const after = await provider.provideCompletionItems(
    afterValue,
    new vscode.Position(0, afterValue.lineAt(0).text.length)
  );
  assert.deepEqual(after, [], '已闭合引号后、无空格时不应提示属性');

  const afterSpace = new FakeDocument('<wd-button type="primary" ');
  const next = await provider.provideCompletionItems(
    afterSpace,
    new vscode.Position(0, afterSpace.lineAt(0).text.length)
  );
  assert.ok(next.length > 0, '空白分隔后应提示下一个属性');
});

test('标签补全项附带领先的排序与片段', async () => {
  await seed();
  const document = new FakeDocument('<wd-bu');
  const items = await provider.provideCompletionItems(document, new vscode.Position(0, 6));
  const button = items.find((item: any) => labelOf(item) === 'wd-button');

  assert.ok(button);
  assert.match(button.insertText.value, /<wd-button \$0><\/wd-button>|wd-button \$0><\/wd-button>/);
  assert.equal(button.sortText, '0');
});

test('组件 hover：卡片内容 + 统计 + 查看详情文档命令链接', async () => {
  await seed();
  const hover = await provider.provideHover(new FakeDocument('<wd-button>'), new vscode.Position(0, 5));

  assert.ok(hover);
  const md = String((hover!.contents as any).value);
  assert.match(md, /wd-button/);
  assert.match(md, /属性 \*\*2\*\*/); // seed: type / disabled
  assert.match(md, /事件 \*\*1\*\*/); // seed: click
  assert.match(md, /查看详情文档/);
  assert.match(md, /command:wot-ui-intellisense\.showComponentDoc/);
});

test('检测中：hover 返回占位提示、补全返回空', async () => {
  await seed();
  const state = ExtensionState.getInstance();
  state.setDetecting(true);
  try {
    const hover = await provider.provideHover(new FakeDocument('<wd-button>'), new vscode.Position(0, 5));
    assert.ok(hover);
    assert.match(hover.contents.value, /正在检测/);

    const items = await provider.provideCompletionItems(new FakeDocument('<wd-'), new vscode.Position(0, 4));
    assert.deepEqual(items, []);
  } finally {
    state.setDetecting(false);
  }
});

test('插槽补全：<template # 列出组件插槽名', async () => {
  await seed();
  const document = new FakeDocument('<wd-card>\n  <template #');
  const items = await provider.provideCompletionItems(
    document,
    new vscode.Position(1, document.lineAt(1).text.length)
  );
  const labels = items.map(labelOf);
  assert.ok(labels.includes('header'), '缺少 header 插槽');
  assert.ok(labels.includes('default'), '缺少 default 插槽');
  assert.ok(labels.includes('footer'), '缺少 footer 插槽');
});

test('插槽补全：v-slot: 语法同样生效', async () => {
  await seed();
  const document = new FakeDocument('<wd-card>\n  <template v-slot:');
  const items = await provider.provideCompletionItems(
    document,
    new vscode.Position(1, document.lineAt(1).text.length)
  );
  const labels = items.map(labelOf);
  assert.ok(labels.includes('header'));
});

test('插槽 hover：光标在 #header 上展示插槽文档与详情链接', async () => {
  await seed();
  const document = new FakeDocument('<wd-card>\n  <template #header>');
  const lineText = document.lineAt(1).text;
  const col = lineText.indexOf('header') + 2;
  const hover = await provider.provideHover(document, new vscode.Position(1, col));

  assert.ok(hover, '应返回插槽 hover');
  const md = String((hover!.contents as any).value);
  assert.match(md, /header/);
  assert.match(md, /插槽/);
  assert.match(md, /查看详情文档/);
});

test(':prop 动态绑定补全仅属性且使用 : 前缀', async () => {
  await seed();
  const document = new FakeDocument('<wd-button :');
  const items = await provider.provideCompletionItems(
    document,
    new vscode.Position(0, document.lineAt(0).text.length)
  );
  const labels = items.map(labelOf);
  assert.ok(labels.includes('type'));
  assert.ok(labels.includes('disabled'));
  assert.ok(!labels.includes('@click'), '动态绑定不应出现事件');
  assert.ok(!labels.includes('custom-class'), '动态绑定不应出现外部样式类');

  const typeItem = items.find((item: any) => labelOf(item) === 'type');
  assert.match(typeItem.insertText.value, /^:type="/);
});

test('@event 补全仅事件', async () => {
  await seed();
  const document = new FakeDocument('<wd-button @');
  const items = await provider.provideCompletionItems(
    document,
    new vscode.Position(0, document.lineAt(0).text.length)
  );
  const labels = items.map(labelOf);
  assert.ok(labels.includes('@click'));
  assert.ok(!labels.includes('type'), '事件模式不应出现属性');
  assert.ok(!labels.includes('custom-class'), '事件模式不应出现外部样式类');
});

test('ts 文档：只处理 Hook，< 不返回组件标签补全', async () => {
  await seed();
  const document = new FakeDocument('<wd-', { languageId: 'typescript' });
  const items = await provider.provideCompletionItems(document, new vscode.Position(0, 4));
  assert.deepEqual(items, [], 'ts 文件不应出现 wd-* 组件标签补全');
});

test('ts 文档：Hook 变量 hover 返回组合式函数卡片', async () => {
  await seed();
  const text = [
    "import { useToast } from 'wot-design-uni'",
    'const toast = useToast()',
    'toast.show()',
  ].join('\n');
  const document = new FakeDocument(text, { languageId: 'typescript' });
  const hover = await provider.provideHover(document, new vscode.Position(1, 7));

  assert.ok(hover, 'ts 文件 Hook 变量应有 hover');
  const md = String((hover!.contents as any).value);
  assert.match(md, /toast hook/);
  assert.match(md, /组合式函数/);
  assert.match(md, /查看详情文档/);
});

test('组件 hover：展示方法数量与方法列表', async () => {
  await seed();
  const hover = await provider.provideHover(new FakeDocument('<wd-card>'), new vscode.Position(0, 5));
  assert.ok(hover);
  const md = String((hover!.contents as any).value);
  assert.match(md, /方法 \*\*1\*\*/);
  assert.match(md, /open/);
});
