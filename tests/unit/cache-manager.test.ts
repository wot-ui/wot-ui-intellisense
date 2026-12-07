import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { installVscodeStub } from '../helpers/vscode-stub';

installVscodeStub();
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ComponentCacheManager, CACHE_SCHEMA_VERSION } = require('../../src/services/cache/cache-manager');

const extensionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'wot-cache-'));
const cacheManager = ComponentCacheManager.getInstance({ extensionPath });

function component(name: string) {
  return { name, version: 'v2', documentation: `${name} docs`, lastUpdated: 0 };
}

test('初始化时创建 v1/v2/vx 缓存目录', () => {
  for (const version of ['v1', 'v2', 'vx']) {
    assert.ok(fs.existsSync(path.join(extensionPath, 'cache', version)), `缺少目录 ${version}`);
  }
});

test('保存后可读取组件数据', async () => {
  await cacheManager.saveComponentData('v2', 'button', component('button'));
  const data = cacheManager.getComponentData('v2', 'button');

  assert.ok(data);
  assert.equal(data.name, 'button');
  assert.equal(typeof data.lastUpdated, 'number');
});

test('camelCase 名称回退到 kebab 文件名', async () => {
  await cacheManager.saveComponentData('v2', 'input-number', component('input-number'));
  const data = cacheManager.getComponentData('v2', 'inputNumber');

  assert.ok(data);
  assert.equal(data.name, 'input-number');
});

test('缓存列表与空判定', async () => {
  assert.equal(cacheManager.isVersionCacheEmpty('vx'), true);
  assert.deepEqual(cacheManager.getCachedComponents('vx'), []);

  await cacheManager.saveComponentData('vx', 'button', component('button'));
  assert.equal(cacheManager.isVersionCacheEmpty('vx'), false);
  assert.ok(cacheManager.getCachedComponents('vx').includes('button'));
});

test('读取不存在的组件返回 null', () => {
  assert.equal(cacheManager.getComponentData('v2', 'not-exist'), null);
});

test('meta 与重建判断：无 meta / 版本变化 / 不完整都要重建', () => {
  assert.equal(cacheManager.needsRebuild('vtest', '9.9.9'), true);

  cacheManager.saveVersionMeta('vtest', {
    version: 'vtest',
    packageVersion: '9.9.9',
    schemaVersion: CACHE_SCHEMA_VERSION,
    builtAt: Date.now(),
    componentCount: 1,
    complete: true,
  });
  assert.equal(cacheManager.needsRebuild('vtest', '9.9.9'), false);
  assert.equal(cacheManager.needsRebuild('vtest', '9.9.8'), true);

  cacheManager.saveVersionMeta('vtest', {
    version: 'vtest',
    packageVersion: '9.9.9',
    schemaVersion: CACHE_SCHEMA_VERSION,
    builtAt: Date.now(),
    componentCount: 1,
    complete: false,
  });
  assert.equal(cacheManager.needsRebuild('vtest', '9.9.9'), true);
});

test('meta 文件不计入组件列表', async () => {
  await cacheManager.saveComponentData('vmeta', 'x', component('x'));
  cacheManager.saveVersionMeta('vmeta', {
    version: 'vmeta',
    packageVersion: '1.0.0',
    builtAt: Date.now(),
    componentCount: 1,
    complete: true,
  });

  assert.deepEqual(cacheManager.getCachedComponents('vmeta'), ['x']);
});

test('清空版本缓存同时清除磁盘与内存', async () => {
  await cacheManager.saveComponentData('vclear', 'y', component('y'));
  assert.ok(cacheManager.getComponentData('vclear', 'y'));

  cacheManager.clearVersionCache('vclear');

  assert.equal(cacheManager.getComponentData('vclear', 'y'), null);
  assert.deepEqual(cacheManager.getCachedComponents('vclear'), []);
});

test('写入后内存命中，不再依赖磁盘（删除文件仍可读）', async () => {
  await cacheManager.saveComponentData('vmem', 'z', component('z'));
  const file = path.join(extensionPath, 'cache', 'vmem', 'z.json');
  assert.ok(fs.existsSync(file));
  fs.unlinkSync(file);

  const cached = cacheManager.getComponentData('vmem', 'z');
  assert.ok(cached);
  assert.equal(cached.name, 'z');
});
