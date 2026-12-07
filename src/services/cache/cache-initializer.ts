import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { CACHE_SCHEMA_VERSION, ComponentCacheManager } from '../cache/cache-manager';
import { MarkdownParser } from '../parsers/MarkdownParser';
import { COMPONENT_MAP as V1_COMPONENT_MAP, packageVersion as v1PackageVersion } from '../../version_comp_map/v1';
import { COMPONENT_MAP as V2_COMPONENT_MAP, packageVersion as v2PackageVersion } from '../../version_comp_map/v2';
import { COMPONENT_MAP as VX_COMPONENT_MAP, packageVersion as vxPackageVersion } from '../../version_comp_map/vx';


/**
 * 缓存初始化器
 * 负责解析 MD 文件并初始化缓存
 */
export class CacheInitializer {
  private cacheManager: ComponentCacheManager;
  private extensionPath: string;
  
  constructor(context: vscode.ExtensionContext) {
    this.cacheManager = ComponentCacheManager.getInstance(context);
    this.extensionPath = context.extensionPath;
  }

  /**
   * 初始化指定版本的缓存
   */
  async initialize(
    version: 'v1' | 'v2' | 'vx',
    onProgress?: (done: number, total: number) => void
  ): Promise<void> {
    const componentMap = version === 'v2' ? V2_COMPONENT_MAP : version === 'vx' ? VX_COMPONENT_MAP : V1_COMPONENT_MAP;
    const packageVersion = version === 'v2' ? v2PackageVersion : version === 'vx' ? vxPackageVersion : v1PackageVersion;

    // 缓存存在且 packageVersion 一致、上次构建完整，才跳过；否则重建
    if (!this.cacheManager.needsRebuild(version, packageVersion)) {
      console.log(`[CacheInitializer] ${version} 缓存已是最新（${packageVersion}），跳过初始化`);
      return;
    }

    console.log(`[CacheInitializer] 开始初始化 ${version} 缓存（${packageVersion}）...`);
    this.cacheManager.clearVersionCache(version);

    const parser = new MarkdownParser(version);
    let savedCount = 0;

    for (let index = 0; index < componentMap.length; index++) {
      const config = componentMap[index];
      try {
        const tagName = config.tag.replace(/^wd-/, '');
        const parseName = config.docSource || tagName;
        
        const mdFilePath = this.getMarkdownFilePath(parseName, version);
        if (!fs.existsSync(mdFilePath)) {
          console.warn(`[CacheInitializer] MD 文件不存在: ${parseName}.md`);
        } else {
          const mdContent = await fs.promises.readFile(mdFilePath, 'utf-8');

          // 使用统一的解析器
          const componentData = parser.parseComponent(
            mdContent,
            tagName,
            packageVersion,
            config.docSource,
            config.headingAliases
          );

          if (componentData) {
            await this.cacheManager.saveComponentData(version, tagName, componentData);
            savedCount++;
            console.log(`[CacheInitializer] 已缓存: ${tagName}`);
          }
        }
      } catch (error) {
        console.error(`[CacheInitializer] 解析失败: ${config.tag}`, error);
      }
      onProgress?.(index + 1, componentMap.length);
    }

    // 只有全部解析成功才标记 complete，否则下次启动会重试
    this.cacheManager.saveVersionMeta(version, {
      version,
      packageVersion,
      schemaVersion: CACHE_SCHEMA_VERSION,
      builtAt: Date.now(),
      componentCount: savedCount,
      complete: savedCount === componentMap.length
    });

    console.log(`[CacheInitializer] ${version} 缓存初始化完成: ${savedCount}/${componentMap.length}`);
  }

  /**
   * 获取 MD 文件路径
   */
  private getMarkdownFilePath(componentName: string, version: string): string {
    return path.join(this.extensionPath, 'component', version, `${componentName}.md`);
    // return path.join(this.extensionPath, 'src', 'component', version, `${componentName}.md`);
  }
}
