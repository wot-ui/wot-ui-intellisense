import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DocumentCache } from '../../src/services/cache/document-cache';

function setup(): { root: string; dir: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wot-doc-'));
  const dir = path.join(root, 'component', 'v2');
  fs.mkdirSync(dir, { recursive: true });
  return { root, dir };
}

test('DocumentCache: 读取全文并去除 frontmatter', () => {
  const { root, dir } = setup();
  fs.writeFileSync(
    path.join(dir, 'gap.md'),
    '---\ntitle: gap\n---\n# Gap 间距\n\n正文内容',
    'utf-8'
  );

  const cache = new DocumentCache(root);
  const content = cache.get('v2', 'gap');

  assert.ok(content);
  assert.ok(content!.startsWith('# Gap'));
  assert.ok(!content!.includes('title: gap'));
  cache.dispose();
});

test('DocumentCache: 命中内存后删除文件仍可读', () => {
  const { root, dir } = setup();
  const file = path.join(dir, 'keep.md');
  fs.writeFileSync(file, '# Keep\n', 'utf-8');

  const cache = new DocumentCache(root);
  assert.ok(cache.get('v2', 'keep'));
  fs.unlinkSync(file);

  assert.equal(cache.get('v2', 'keep'), '# Keep\n');
  cache.dispose();
});

test('DocumentCache: 文件不存在返回 null', () => {
  const { root } = setup();
  const cache = new DocumentCache(root);
  assert.equal(cache.get('v2', 'missing'), null);
  cache.dispose();
});

test('DocumentCache: 超过 TTL 且文件已删除则失效', async () => {
  const { root, dir } = setup();
  const file = path.join(dir, 'ttl.md');
  fs.writeFileSync(file, '# TTL\n', 'utf-8');

  const cache = new DocumentCache(root, { ttlMs: 20 });
  assert.ok(cache.get('v2', 'ttl'));
  fs.unlinkSync(file);

  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(cache.get('v2', 'ttl'), null);
  cache.dispose();
});

test('DocumentCache: 超出上限按 LRU 淘汰最久未用', () => {
  const { root, dir } = setup();
  for (const name of ['a', 'b', 'c']) {
    fs.writeFileSync(path.join(dir, `${name}.md`), `# ${name}\n`, 'utf-8');
  }

  const cache = new DocumentCache(root, { maxEntries: 2, ttlMs: 60_000 });
  cache.get('v2', 'a');
  cache.get('v2', 'b');
  cache.get('v2', 'c'); // 触发淘汰最久未用的 a

  for (const name of ['a', 'b', 'c']) {
    fs.unlinkSync(path.join(dir, `${name}.md`));
  }

  assert.equal(cache.get('v2', 'a'), null, 'a 应已被淘汰');
  assert.ok(cache.get('v2', 'c'), 'c 应仍在内存');
  cache.dispose();
});
