import * as fs from 'fs';
import * as path from 'path';

interface DocEntry {
  content: string;
  expiresAt: number;
}

const DEFAULT_MAX_ENTRIES = 30;
const DEFAULT_TTL_MS = 5 * 60 * 1000;

/**
 * 组件文档全文的懒加载缓存。
 *
 * 目的：标签 hover 需要整篇文档，但全文体积大，不能塞进组件缓存。
 * 策略：只有真正 hover 到的文档才读盘并进入内存；
 *      - LRU：超过上限淘汰最久未用的条目
 *      - TTL：超过存活时间自动失效（访问时 + 定时双重清理）
 */
export class DocumentCache {
  private readonly extensionPath: string;
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly store = new Map<string, DocEntry>();
  private readonly timer?: NodeJS.Timeout;

  constructor(
    extensionPath: string,
    options?: { maxEntries?: number; ttlMs?: number }
  ) {
    this.extensionPath = extensionPath;
    this.maxEntries = options?.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;

    // 定期清理过期条目，避免长期驻留内存
    this.timer = setInterval(() => this.pruneExpired(), this.ttlMs);
    this.timer.unref?.();
  }

  /**
   * 获取某版本文档全文（已去除 YAML frontmatter）。命中内存则刷新 LRU 位置。
   * 找不到文件返回 null。
   */
  get(version: string, docFile: string): string | null {
    const key = `${version}:${docFile}`;
    const now = Date.now();
    const hit = this.store.get(key);

    if (hit) {
      if (hit.expiresAt > now) {
        // 刷新 LRU：删掉再插到末尾
        this.store.delete(key);
        this.store.set(key, hit);
        return hit.content;
      }
      this.store.delete(key);
    }

    const filePath = path.join(
      this.extensionPath,
      'component',
      version,
      `${docFile}.md`
    );

    try {
      if (!fs.existsSync(filePath)) {
        return null;
      }
      const content = stripFrontmatter(fs.readFileSync(filePath, 'utf-8'));
      this.store.set(key, { content, expiresAt: now + this.ttlMs });
      this.evictOverflow();
      return content;
    } catch {
      return null;
    }
  }

  clear(): void {
    this.store.clear();
  }

  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.store.clear();
  }

  private evictOverflow(): void {
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.store.delete(oldestKey);
    }
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.store) {
      if (entry.expiresAt <= now) {
        this.store.delete(key);
      }
    }
  }
}

function stripFrontmatter(markdown: string): string {
  return markdown
    .replace(/^\uFEFF/, '')
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}
