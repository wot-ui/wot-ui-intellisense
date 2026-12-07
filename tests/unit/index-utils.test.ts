import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installVscodeStub, FakeDocument } from '../helpers/vscode-stub';

const vscode = installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { camelToKebab, kebabToCamel, getAttributeInfoAtPosition } = require('../../src/utils/new_index');

test('camelToKebab / kebabToCamel 互转', () => {
  assert.equal(camelToKebab('modelValue'), 'model-value');
  assert.equal(camelToKebab('disabled'), 'disabled');
  assert.equal(kebabToCamel('model-value'), 'modelValue');
});

test('定位普通属性', () => {
  const document = new FakeDocument('<wd-button type="primary"></wd-button>');
  const info = getAttributeInfoAtPosition(document, new vscode.Position(0, 12));

  assert.ok(info);
  assert.equal(info.tagName, 'wd-button');
  assert.equal(info.attrName, 'type');
  assert.equal(info.isEvent, false);
  assert.equal(info.isDynamic, false);
});

test('识别事件与动态绑定', () => {
  const eventDoc = new FakeDocument('<wd-button @click="onClick"></wd-button>');
  const eventInfo = getAttributeInfoAtPosition(eventDoc, new vscode.Position(0, 13));
  assert.ok(eventInfo);
  assert.equal(eventInfo.isEvent, true);
  assert.equal(eventInfo.attrName, 'click');

  const bindingDoc = new FakeDocument('<wd-button :disabled="true"></wd-button>');
  const bindingInfo = getAttributeInfoAtPosition(bindingDoc, new vscode.Position(0, 15));
  assert.ok(bindingInfo);
  assert.equal(bindingInfo.isDynamic, true);
  assert.equal(bindingInfo.attrName, 'disabled');
});

test('多行标签也能定位属性', () => {
  const document = new FakeDocument(['<wd-button', '  type="primary"', '  @click="go"', '>'].join('\n'));
  const info = getAttributeInfoAtPosition(document, new vscode.Position(1, 5));
  assert.ok(info);
  assert.equal(info.tagName, 'wd-button');
  assert.equal(info.attrName, 'type');
});

test('属性值包含 > 时不被截断', () => {
  const document = new FakeDocument('<wd-button label="a > b" type="x"></wd-button>');
  const info = getAttributeInfoAtPosition(document, new vscode.Position(0, 26));

  assert.ok(info);
  assert.equal(info.tagName, 'wd-button');
  assert.equal(info.attrName, 'type');
});
