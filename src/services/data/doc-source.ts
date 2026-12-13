import * as fs from 'fs';
import * as path from 'path';
import type { CssVarData, DemoData } from '../../types/component';
import type { ExternalComponent, ExternalDataset } from './cli-source';

export type LibraryVersion = 'v1' | 'v2' | 'vx';

export interface DocLookupConfig {
  tag: string;
  docSource?: string;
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
 * - 数据集缺该组件时回退内置 md，保证极端情况下仍可用；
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
      return builtinGetDoc(extensionPath, version, config);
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
