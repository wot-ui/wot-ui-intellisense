import * as fs from 'fs';
import * as path from 'path';
import type { CssVarData, DemoData } from '../../types/component';
import type { ExternalComponent, ExternalDataset } from './cli-source';

export type LibraryVersion = 'v1' | 'v2' | 'vx';

export interface DocLookupConfig {
  tag: string;
  docSource?: string;
  /** 是否为 Hooks（useXxx）。CLI 组件列表不含 hooks，其文档始终来自内置。 */
  isHook?: boolean;
}

export interface ResolvedDoc {
  doc: string;
  docFile: string;
}

export interface DocSource {
  kind: 'builtin' | 'cli';
  /** 用于写入 ComponentData.packageVersion 与展示的数据版本 */
  dataVersion: string;
  /** 用于判断缓存是否需要重建（来源 + 版本 + 文件变更） */
  signature: string;
  getDoc(config: DocLookupConfig, version: LibraryVersion): ResolvedDoc | null;
  /** 可选的结构化补充数据（cssVars / demos），仅 CLI 数据源提供。 */
  getExtras(config: DocLookupConfig): { cssVars?: CssVarData[]; demos?: DemoData[] } | null;
}

function builtinGetDoc(
  extensionPath: string,
  version: LibraryVersion,
  config: DocLookupConfig
): ResolvedDoc | null {
  const parseName = config.docSource || config.tag.replace(/^wd-/, '');
  const filePath = path.join(extensionPath, 'component', version, `${parseName}.md`);
  try {
    if (!fs.existsSync(filePath)) {
      return null;
    }
    return { doc: fs.readFileSync(filePath, 'utf-8'), docFile: parseName };
  } catch {
    return null;
  }
}

/**
 * 以外部数据集（CLI）为文档来源的 DocSource：
 * - 优先用数据集里的 doc（open-wot 原生 Markdown）解析组件；
 * - hooks 不在 CLI 组件列表里，文档始终回退内置 md；
 * - 普通组件在该数据集里缺失时返回 null（视为「该版本没有」，不再回退内置）；
 * - cssVars / demos 通过 getExtras 暴露，供 CacheInitializer 合并。
 */
function createExternalSource(
  dataset: ExternalDataset,
  extensionPath: string,
  version: LibraryVersion
): DocSource {
  const resolveComponent = (
    config: DocLookupConfig
  ): { parseName: string; component: ExternalComponent } | null => {
    const parseName = config.docSource || config.tag.replace(/^wd-/, '');
    for (const tag of [`wd-${parseName}`, config.tag]) {
      const component = dataset.byTag.get(tag);
      if (component) {
        return { parseName, component };
      }
    }
    return null;
  };

  return {
    kind: 'cli',
    dataVersion: dataset.version,
    signature: `cli:${version}:${dataset.signature}`,
    getDoc: (config) => {
      const found = resolveComponent(config);
      if (found?.component.doc) {
        return { doc: found.component.doc, docFile: found.parseName };
      }
      // hooks 不在 CLI 组件列表里，文档仍回退内置；普通组件缺失则视为「该版本没有」，不再回退内置。
      return config.isHook ? builtinGetDoc(extensionPath, version, config) : null;
    },
    getExtras: (config) => {
      const found = resolveComponent(config);
      if (!found) {
        return null;
      }
      return { cssVars: found.component.cssVars, demos: found.component.demos };
    },
  };
}

/**
 * 组件配置的最小结构（与 version_comp_map 的 ComponentConfig 结构兼容）。
 */
export interface ComponentConfigLike {
  tag: string;
  docSource?: string;
  isHook?: boolean;
}

/**
 * 依据 CLI 数据集裁剪组件清单，用于「展示对应版本」：
 * - 保留能在数据集中解析到文档的组件（含 docSource 别名，如 wd-col/wd-row → wd-layout）；
 * - 保留 hooks（数据集不含 hooks，文档来自内置）；
 * - 数据集里有、映射未收录的新组件补进来（docSource 取 tag 去掉 wd- 前缀）。
 * 这样旧版本项目不会出现该版本不存在的组件，也不依赖回退最新内置。
 */
export function resolveComponentsForDataset<T extends ComponentConfigLike>(
  base: T[],
  dataset: ExternalDataset
): T[] {
  // 必须以「有 doc」为准：只有能解析文档的组件才会进缓存，否则会让整批缓存永远 complete=false、反复重建。
  const hasDoc = (parseName: string, tag: string): boolean => {
    const component = dataset.byTag.get(`wd-${parseName}`) || dataset.byTag.get(tag);
    return !!component?.doc;
  };
  const kept: T[] = [];
  const covered = new Set<string>();
  for (const config of base) {
    if (config.isHook) {
      kept.push(config);
      continue;
    }
    const parseName = config.docSource || config.tag.replace(/^wd-/, '');
    if (hasDoc(parseName, config.tag)) {
      kept.push(config);
      covered.add(parseName);
      covered.add(config.tag);
    }
  }
  for (const [tag, component] of dataset.byTag) {
    // 数据集里无文档的（如内部组件 wd-portal-host）不补入，避免缓存永远不完整。
    if (!component.doc) {
      continue;
    }
    const docSource = tag.replace(/^wd-/, '');
    if (!covered.has(tag) && !covered.has(docSource)) {
      kept.push({ tag, docSource, isHook: false } as T);
      covered.add(tag);
      covered.add(docSource);
    }
  }
  return kept;
}

/**
 * 解析数据来源（两态）：
 * - v1：始终内置（open-wot 无 v1 数据）；
 * - 传入 CLI 数据集且未强制内置：使用 CLI 数据；
 * - 否则：使用内置 md。
 */
export function createDocSource(options: {
  extensionPath: string;
  version: LibraryVersion;
  builtinPackageVersion: string;
  /** 兼容保留：当前仅 CLI / 内置两态，不再按项目版本在磁盘快照中择优。 */
  projectVersion?: string;
  /** 外部数据源（如用户同意使用 CLI 数据）。存在时优先于内置。 */
  externalDataset?: ExternalDataset | null;
  /** 强制只用内置数据（用户选择「仅内置」模式）。 */
  preferBuiltinOnly?: boolean;
}): DocSource {
  const { extensionPath, version, builtinPackageVersion, externalDataset } = options;
  const builtinSig = `builtin:${version}:${builtinPackageVersion}`;

  const builtinSource: DocSource = {
    kind: 'builtin',
    dataVersion: builtinPackageVersion,
    signature: builtinSig,
    getDoc: (config) => builtinGetDoc(extensionPath, version, config),
    getExtras: () => null,
  };

  if (version === 'v1' || options.preferBuiltinOnly) {
    return builtinSource;
  }

  if (externalDataset && externalDataset.kind === 'cli' && externalDataset.byTag.size > 0) {
    return createExternalSource(externalDataset, extensionPath, version);
  }

  return builtinSource;
}
