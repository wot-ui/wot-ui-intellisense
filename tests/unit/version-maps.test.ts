import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { COMPONENT_MAP as V1_MAP, packageVersion as V1_VERSION } from '../../src/version_comp_map/v1';
import { COMPONENT_MAP as V2_MAP, packageVersion as V2_VERSION } from '../../src/version_comp_map/v2';
import { COMPONENT_MAP as VX_MAP, packageVersion as VX_VERSION } from '../../src/version_comp_map/vx';
import type { ComponentConfig } from '../../src/version_comp_map/v2';

const ROOT = path.resolve(__dirname, '../../../');

function assertMapIntegrity(version: string, map: ComponentConfig[], packageVersion: string) {
  assert.equal(typeof packageVersion, 'string');
  assert.ok(packageVersion.length > 0);

  const seen = new Set<string>();
  for (const config of map) {
    assert.ok(/^(wd-|use-)/.test(config.tag), `${version}: 非法 tag ${config.tag}`);
    assert.ok(!seen.has(config.tag), `${version}: 重复 tag ${config.tag}`);
    seen.add(config.tag);

    const tagName = config.tag.replace(/^wd-/, '');
    const docName = config.docSource || tagName;
    const docPath = path.join(ROOT, 'component', version, `${docName}.md`);
    assert.ok(fs.existsSync(docPath), `${version}: ${config.tag} 缺少文档 ${docName}.md`);
  }
}

test('v1 映射完整（tag 唯一且文档存在）', () => {
  assertMapIntegrity('v1', V1_MAP, V1_VERSION);
});

test('v2 映射完整（tag 唯一且文档存在）', () => {
  assertMapIntegrity('v2', V2_MAP, V2_VERSION);
});

test('vx 映射完整（tag 唯一且文档存在）', () => {
  assertMapIntegrity('vx', VX_MAP, VX_VERSION);
});

test('vx 不含 Hook，且使用 table-column 命名', () => {
  const tags = VX_MAP.map((c) => c.tag);

  assert.ok(tags.every((tag) => tag.startsWith('wd-')));
  assert.ok(tags.includes('wd-table-column'));
  assert.ok(!tags.includes('wd-table-col'));
});

test('v2 同时保留 table-col 与 table-column（兼容新旧）', () => {
  const tags = V2_MAP.map((c) => c.tag);

  assert.ok(tags.includes('wd-table-col'));
  assert.ok(tags.includes('wd-table-column'));
});

test('v2 收录真实布局组件 wd-layout（与 CLI 数据一致），同时保留 wd-row/wd-col', () => {
  const tags = V2_MAP.map((c) => c.tag);
  assert.ok(tags.includes('wd-layout'), 'wd-layout 应存在（CLI 的真实 tag）');
  assert.ok(tags.includes('wd-row'));
  assert.ok(tags.includes('wd-col'));
});
