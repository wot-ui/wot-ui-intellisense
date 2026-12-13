import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub } from '../helpers/vscode-stub';

installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { resolveDocumentFamily } = require('../../src/utils/resolve-doc-version');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ExtensionState } = require('../../src/services/state');

function fakeDoc(fsPath?: string): any {
  return { uri: fsPath ? { fsPath } : undefined, languageId: 'vue' };
}

test('无 uri 时回退到 activeVersion', () => {
  ExtensionState.getInstance().setActiveVersion('v2');
  assert.equal(resolveDocumentFamily(fakeDoc()), 'v2');
});

test('monorepo：不同子包按就近 package.json 解析出不同组件线', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wot-resolve-'));
  const pkgA = path.join(root, 'pkg-a');
  const pkgB = path.join(root, 'pkg-b');
  fs.mkdirSync(pkgA);
  fs.mkdirSync(pkgB);
  fs.writeFileSync(
    path.join(pkgA, 'package.json'),
    JSON.stringify({ dependencies: { '@wot-ui/ui': '^2.5.1' } })
  );
  fs.writeFileSync(
    path.join(pkgB, 'package.json'),
    JSON.stringify({ dependencies: { '@wot-ui/x': '^2.5.1' } })
  );

  assert.equal(resolveDocumentFamily(fakeDoc(path.join(pkgA, 'a.vue'))), 'v2');
  assert.equal(resolveDocumentFamily(fakeDoc(path.join(pkgB, 'b.vue'))), 'vx');
});
