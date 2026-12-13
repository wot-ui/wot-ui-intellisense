import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installVscodeStub } from '../helpers/vscode-stub';

const stub = installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { isWorkspaceTrusted } = require('../../src/utils/trust');

test('isWorkspaceTrusted：默认按信任处理', () => {
  stub.workspace.isTrusted = true;
  assert.equal(isWorkspaceTrusted(), true);
});

test('isWorkspaceTrusted：受限模式（isTrusted=false）返回 false', () => {
  stub.workspace.isTrusted = false;
  assert.equal(isWorkspaceTrusted(), false);
  stub.workspace.isTrusted = true; // 还原，避免影响同进程其它测试
});

test('isWorkspaceTrusted：字段缺失（undefined）按信任处理', () => {
  delete stub.workspace.isTrusted;
  assert.equal(isWorkspaceTrusted(), true);
  stub.workspace.isTrusted = true;
});
