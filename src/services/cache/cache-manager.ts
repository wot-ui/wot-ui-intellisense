import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ComponentData } from '../../types/component';

const META_FILE = '_meta.json';

// 解析逻辑变更时递增，旧缓存会自动重建
// v3: ComponentData 新增 docFile（标签 hover 懒加载全文用），需重建以补齐字段
// v4: 修复事件/插槽/数据结构表头别名与共享文档子组件小节解析，需重建旧缓存
export const CACHE_SCHEMA_VERSION = 4;

export interface VersionCacheMeta {
  version: string;
  packageVersion: string;
  schemaVersion?: number;
  builtAt: number;
  componentCount: number;
  complete: boolean;
}

/**
 * 缓存管理器
 * 负责缓存的读写操作：
 * - 优先使用 globalStorageUri（可写、跨版本稳定），回退到 extensionPath/cache（兼容测试/旧环境）
 * - 内存缓存，避免每次读取都 readFileSync + JSON.parse
 * - 版本级 meta，支持按 packageVersion 失效与原子写入
 */
export class ComponentCacheManager {
  private static instance: ComponentCacheManager;
  private cacheDir: string;
  private extensionPath: string;
  private memoryCache = new Map<string, ComponentData>();
  private componentLists = new Map<string, string[]>();

  private constructor(context: vscode.ExtensionContext) {
    this.extensionPath = context.extensionPath;
    const globalStorage = context.globalStorageUri?.fsPath;
    this.cacheDir = globalStorage
      ? path.join(globalStorage, 'cache')
      : path.join(this.extensionPath, 'cache');
    this.ensureCacheDir();
  }

  public static getInstance(context?: vscode.ExtensionContext): ComponentCacheManager {
    if (!ComponentCacheManager.instance) {
      if (!context) {
        throw new Error('ComponentCacheManager must be initialized with context first');
      }
      ComponentCacheManager.instance = new ComponentCacheManager(context);
    }
    return ComponentCacheManager.instance;
  }

  public getCacheDir(): string {
    return this.cacheDir;
  }

  /**
   * 确保缓存目录存在
   */
  private ensureCacheDir(): void {
    if (!fs.existsSync(this.cacheDir)) {
      fs.mkdirSync(this.cacheDir, { recursive: true });
    }

    ['v1', 'v2', 'vx'].forEach(version => {
      const versionDir = path.join(this.cacheDir, version);
      if (!fs.existsSync(versionDir)) {
        fs.mkdirSync(versionDir, { recursive: true });
      }
    });
  }

  /**
   * 获取缓存文件路径
   */
  private getCacheFilePath(version: string, componentName: string): string {
    const versionDir = path.join(this.cacheDir, version);
    if (!fs.existsSync(versionDir)) {
      fs.mkdirSync(versionDir, { recursive: true });
    }
    return path.join(versionDir, `${componentName}.json`);
  }

  private memoryKey(version: string, componentName: string): string {
    return `${version}:${componentName}`;
  }

  /**
   * 读取缓存数据（先内存，再磁盘）
   */
  getComponentData(version: string, componentName: string): ComponentData | null {
    const possibleNames = [componentName, this.camelToKebab(componentName)];

    for (const name of possibleNames) {
      const memoryKey = this.memoryKey(version, name);
      const cached = this.memoryCache.get(memoryKey);
      if (cached) {
        return cached;
      }

      try {
        const cacheFile = this.getCacheFilePath(version, name);
        if (fs.existsSync(cacheFile)) {
          const fileContent = fs.readFileSync(cacheFile, 'utf-8');
          const data = JSON.parse(fileContent) as ComponentData;
          this.memoryCache.set(memoryKey, data);
          return data;
        }
      } catch (error) {
        console.error(`读取缓存失败: ${version}/${name}`, error);
      }
    }

    return null;
  }

  /**
   * 保存缓存数据（同时更新内存与磁盘，原子写入）
   */
  async saveComponentData(version: string, componentName: string, data: ComponentData): Promise<void> {
    try {
      const fileData: ComponentData = {
        ...data,
        lastUpdated: Date.now()
      };
      this.memoryCache.set(this.memoryKey(version, componentName), fileData);
      this.componentLists.delete(version);

      const cacheFile = this.getCacheFilePath(version, componentName);
      await this.writeFileAtomic(cacheFile, JSON.stringify(fileData, null, 2));
    } catch (error) {
      console.error(`保存缓存失败: ${version}/${componentName}`, error);
    }
  }

  private async writeFileAtomic(file: string, content: string): Promise<void> {
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, content, 'utf-8');
    await fs.promises.rename(tmp, file);
  }

  private writeFileAtomicSync(file: string, content: string): void {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, content, 'utf-8');
    fs.renameSync(tmp, file);
  }

  /**
   * 检查缓存目录是否为空（不把 meta 文件算作组件）
   */
  isVersionCacheEmpty(version: string): boolean {
    return this.getCachedComponents(version).length === 0;
  }

  /**
   * 获取已缓存的组件列表（内存缓存文件列表，写操作时失效）
   */
  getCachedComponents(version: string): string[] {
    const cached = this.componentLists.get(version);
    if (cached) {
      return cached;
    }

    try {
      const versionDir = path.join(this.cacheDir, version);
      if (!fs.existsSync(versionDir)) {
        return [];
      }

      const list = fs.readdirSync(versionDir)
        .filter(f => f.endsWith('.json') && f !== META_FILE)
        .map(f => f.replace(/\.json$/, ''));
      this.componentLists.set(version, list);
      return list;
    } catch (error) {
      console.error(`获取缓存列表失败: ${version}`, error);
      return [];
    }
  }

  getVersionMeta(version: string): VersionCacheMeta | null {
    try {
      const metaPath = path.join(this.cacheDir, version, META_FILE);
      if (!fs.existsSync(metaPath)) {
        return null;
      }
      return JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as VersionCacheMeta;
    } catch (error) {
      console.error(`读取缓存 meta 失败: ${version}`, error);
      return null;
    }
  }

  saveVersionMeta(version: string, meta: VersionCacheMeta): void {
    try {
      const versionDir = path.join(this.cacheDir, version);
      if (!fs.existsSync(versionDir)) {
        fs.mkdirSync(versionDir, { recursive: true });
      }
      const metaPath = path.join(versionDir, META_FILE);
      this.writeFileAtomicSync(metaPath, JSON.stringify(meta, null, 2));
    } catch (error) {
      console.error(`保存缓存 meta 失败: ${version}`, error);
    }
  }

  /**
   * 是否需要重建：无 meta、packageVersion 不一致、或上次构建不完整
   */
  needsRebuild(version: string, packageVersion: string): boolean {
    const meta = this.getVersionMeta(version);
    if (!meta) {
      return true;
    }
    if (meta.schemaVersion !== CACHE_SCHEMA_VERSION) {
      return true;
    }
    if (meta.packageVersion !== packageVersion) {
      return true;
    }
    if (!meta.complete) {
      return true;
    }
    return false;
  }

  /**
   * 清空某版本缓存（磁盘 + 内存）
   */
  clearVersionCache(version: string): void {
    for (const key of [...this.memoryCache.keys()]) {
      if (key.startsWith(`${version}:`)) {
        this.memoryCache.delete(key);
      }
    }
    this.componentLists.delete(version);

    const versionDir = path.join(this.cacheDir, version);
    if (!fs.existsSync(versionDir)) {
      return;
    }
    for (const file of fs.readdirSync(versionDir)) {
      try {
        fs.unlinkSync(path.join(versionDir, file));
      } catch (error) {
        console.error(`清理缓存文件失败: ${version}/${file}`, error);
      }
    }
  }

  /**
   * 驼峰转短横线
   */
  private camelToKebab(str: string): string {
    return str.replace(/([A-Z])/g, '-$1').toLowerCase();
  }
}
