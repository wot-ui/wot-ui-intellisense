import { test } from 'node:test';
import assert from 'node:assert/strict';
import { V1Adapter, V2Adapter } from '../../src/services/adapters/VersionAdapter';

test('V1Adapter: 名称/默认值/描述', () => {
  const adapter = new V1Adapter();

  assert.deepEqual(adapter.parseName('size'), { cleanName: 'size', version: undefined });
  assert.equal(adapter.parseDefault('-'), undefined);
  assert.equal(adapter.parseDefault('`primary`'), 'primary');
  assert.deepEqual(adapter.parseDescription('普通描述'), { description: '普通描述', values: [] });
});

test('V2Adapter: 从名称中提取版本号', () => {
  const adapter = new V2Adapter();

  assert.deepEqual(adapter.parseName('size ^(1.3.8)'), { cleanName: 'size', version: '1.3.8' });
  assert.deepEqual(adapter.parseName('type'), { cleanName: 'type', version: undefined });
});

test('V2Adapter: 从描述中提取枚举值并清理描述', () => {
  const adapter = new V2Adapter();
  const result = adapter.parseDescription('按钮类型，可选值为 `primary`、`success`');

  assert.ok(result.values.includes('primary'));
  assert.ok(result.values.includes('success'));
  assert.ok(!result.description.includes('可选值'));
});

test('V2Adapter: 支持“支持/可选”等枚举写法', () => {
  const adapter = new V2Adapter();

  assert.deepEqual(adapter.parseDescription('对齐方式，支持 `left`、`center`').values, ['left', 'center']);
});

test('V2Adapter: 默认值空字符串与占位符', () => {
  const adapter = new V2Adapter();

  assert.equal(adapter.parseDefault("''"), '');
  assert.equal(adapter.parseDefault('-'), undefined);
  assert.equal(adapter.parseDefault('`1`'), '1');
});

test('V2Adapter: 不把“支持 xxx”的中文描述误判为枚举值', () => {
  const adapter = new V2Adapter();

  assert.deepEqual(
    adapter.parseDescription('是否禁用表单内支持禁用态的表单控件，并禁用表单项点击入口').values,
    []
  );
  assert.deepEqual(adapter.parseDescription('支持 number、number[] 或 { x: number, y: number }').values, []);
  assert.deepEqual(adapter.parseDescription('数字（单位 px）或字符串（如 20rpx）').values, []);
});

test('V2Adapter: 真正的枚举值仍然能提取', () => {
  const adapter = new V2Adapter();

  assert.deepEqual(adapter.parseDescription('对齐方式，支持 vertical、horizontal').values, ['vertical', 'horizontal']);
  assert.deepEqual(
    adapter.parseDescription('支持 `phoneNumber`、`userInfo`（open-type=getAuthorize 时有效）').values,
    ['phoneNumber', 'userInfo']
  );
});
