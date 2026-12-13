import * as vscode from 'vscode';
import { CACHE_SCHEMA_VERSION, ComponentCacheManager } from '../cache/cache-manager';
import { MarkdownParser } from '../parsers/MarkdownParser';
import { createDocSource, resolveComponentsForDataset } from '../data/doc-source';
import type { ExternalDataset } from '../data/cli-source';
import { COMPONENT_MAP as V1_COMPONENT_MAP, packageVersion as v1PackageVersion } from '../../version_comp_map/v1';
import { COMPONENT_MAP as V2_COMPONENT_MAP, packageVersion as v2PackageVersion } from '../../version_comp_map/v2';
import { COMPONENT_MAP as VX_COMPONENT_MAP, packageVersion as vxPackageVersion } from '../../version_comp_map/vx';

/** 一次缓存初始化解析到的数据来源信息，供上层（状态栏 / 版本信息）展示。 */
export interface InitializeResult {
  source: 'builtin' | 'cli';
  dataVersion: string;
  builtinVersion: string;
}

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
    onProgress?: (done: number, total: number) => void,
    projectVersion?: string,
    options?: { externalDataset?: ExternalDataset | null; preferBuiltinOnly?: boolean }
  ): Promise<InitializeResult> {
    const baseMap = (
      version === 'v2' ? V2_COMPONENT_MAP : version === 'vx' ? VX_COMPONENT_MAP : V1_COMPONENT_MAP
    ) as Array<{ tag: string; docSource?: string; isHook?: boolean; headingAliases?: string[] }>;
    // CLI 模式下按数据集裁剪组件清单，保证「展示对应版本」，避免该版本不存在的组件。
    const componentMap = options?.externalDataset
      ? resolveComponentsForDataset(baseMap, options.externalDataset)
      : baseMap;
    const packageVersion = version === 'v2' ? v2PackageVersion : version === 'vx' ? vxPackageVersion : v1PackageVersion;

    // 数据来源中间件：优先已安装的 CLI 数据，否则内置 md
    const docSource = createDocSource({
      extensionPath: this.extensionPath,
      version,
      builtinPackageVersion: packageVersion,
      projectVersion,
      externalDataset: options?.externalDataset,
      preferBuiltinOnly: options?.preferBuiltinOnly,
    });
    const result: InitializeResult = {
      source: docSource.kind,
      dataVersion: docSource.dataVersion,
      builtinVersion: packageVersion,
    };

    // 缓存存在且来源签名一致、上次构建完整，才跳过；否则重建
    if (!this.cacheManager.needsRebuild(version, docSource.signature)) {
      console.log(`[CacheInitializer] ${version} 缓存已是最新（${docSource.kind} ${docSource.dataVersion}），跳过初始化`);
      return result;
    }

    console.log(`[CacheInitializer] 开始初始化 ${version} 缓存（来源=${docSource.kind}, 数据版本=${docSource.dataVersion}）...`);
    this.cacheManager.clearVersionCache(version);

    const parser = new MarkdownParser(version);
    let savedCount = 0;

    for (let index = 0; index < componentMap.length; index++) {
      const config = componentMap[index];
      try {
        const tagName = config.tag.replace(/^wd-/, '');
        const resolvedDoc = docSource.getDoc(config, version);
        if (!resolvedDoc) {
          console.warn(`[CacheInitializer] 未找到文档: ${config.docSource || tagName}`);
        } else {
          // 使用统一的解析器
          const componentData = parser.parseComponent(
            resolvedDoc.doc,
            tagName,
            docSource.dataVersion,
            config.docSource,
            config.headingAliases
          );

          if (componentData) {
            // 合并 open-wot 提供的结构化补充数据（cssVars / demos）
            const extras = docSource.getExtras(config);
            if (extras?.cssVars?.length) {
              componentData.cssVars = extras.cssVars;
            }
            if (extras?.demos?.length) {
              componentData.demos = extras.demos;
            }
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
      packageVersion: docSource.signature,
      schemaVersion: CACHE_SCHEMA_VERSION,
      builtAt: Date.now(),
      componentCount: savedCount,
      complete: savedCount === componentMap.length
    });

    console.log(`[CacheInitializer] ${version} 缓存初始化完成: ${savedCount}/${componentMap.length}`);
    return result;
  }
}
