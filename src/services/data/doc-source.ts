import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { gunzipSync } from 'zlib';
import type { CssVarData, DemoData, EventData, PropData, SlotData } from '../../types/component';
import type { ExternalComponent, ExternalDataset } from './cli-source';
import type { SnapshotComponent, VersionDataset } from '../version-diff';

const CONFIG_SECTION = 'wot-ui-intellisense';
const PACKAGE_NAME = '@wot-ui/cli';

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
  kind: 'builtin' | 'openwot' | 'cli';
  /** 用于写入 ComponentData.packageVersion 与展示的数据版本 */
  dataVersion: string;
  /** 用于判断缓存是否需要重建（来源 + 版本 + 文件变更） */
  signature: string;
  getDoc(config: DocLookupConfig, version: LibraryVersion): ResolvedDoc | null;
  /** 可选的结构化补充数据（cssVars / demos），仅 open-wot 数据源提供。 */
  getExtras(config: DocLookupConfig): { cssVars?: CssVarData[]; demos?: DemoData[] } | null;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
}

function parseSemver(version: string): ParsedSemver | null {
  const match = String(version || '').trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    return null;
  }
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    return 0;
  }
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (pa[key] !== pb[key]) {
      return pa[key] - pb[key];
    }
  }
  return 0;
}

/** 版本与目标版本的"距离"，用于选择最贴近项目 wot-ui 版本的数据。 */
function semverDistance(a: ParsedSemver, target: ParsedSemver): number {
  return (
    Math.abs(a.major - target.major) * 1_000_000 +
    Math.abs(a.minor - target.minor) * 1_000 +
    Math.abs(a.patch - target.patch)
  );
}

function cleanVersion(version?: string): string | null {
  if (!version) {
    return null;
  }
  const cleaned = String(version).replace(/[\^~>=<\s]/g, '');
  return parseSemver(cleaned) ? cleaned : null;
}

function getConfig<T>(key: string, fallback: T): T {
  return vscode.workspace.getConfiguration(CONFIG_SECTION).get<T>(key, fallback) ?? fallback;
}

function globalCliDataDirs(): string[] {
  const dirs: string[] = [];
  const appData = process.env.APPDATA;
  if (appData) {
    dirs.push(path.join(appData, 'npm', 'node_modules'));
  }
  dirs.push(
    path.join(process.env.HOME || '', '.npm-global', 'lib', 'node_modules'),
    '/usr/local/lib/node_modules',
    '/usr/lib/node_modules'
  );
  return dirs.filter(Boolean);
}

function isDataDir(dir: string): boolean {
  try {
    return (
      fs.existsSync(path.join(dir, 'versions.json')) ||
      fs.existsSync(path.join(dir, 'versions.json.gz'))
    );
  } catch {
    return false;
  }
}

/** 定位 open-wot 的数据目录：配置优先 → 工作区 node_modules → 全局安装目录。 */
function resolveOpenWotDataDir(): string | null {
  const configured = getConfig<string>('dataDir', '').trim();
  if (configured) {
    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const abs = path.isAbsolute(configured)
      ? configured
      : workspaceRoot
        ? path.join(workspaceRoot, configured)
        : configured;
    if (isDataDir(abs)) {
      return abs;
    }
  }

  const roots = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
  for (const root of roots) {
    let dir = path.resolve(root);
    for (let depth = 0; depth < 64; depth++) {
      const dataDir = path.join(dir, 'node_modules', '@wot-ui', 'cli', 'data');
      if (isDataDir(dataDir)) {
        return dataDir;
      }
      const parent = path.dirname(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  }

  for (const base of globalCliDataDirs()) {
    const dataDir = path.join(base, PACKAGE_NAME, 'data');
    if (isDataDir(dataDir)) {
      return dataDir;
    }
  }
  return null;
}

function readJsonMaybeGz(basePath: string): { data: unknown; mtimeMs: number } | null {
  const jsonPath = `${basePath}.json`;
  const gzPath = `${basePath}.json.gz`;
  try {
    if (fs.existsSync(jsonPath)) {
      return {
        data: JSON.parse(fs.readFileSync(jsonPath, 'utf-8')),
        mtimeMs: fs.statSync(jsonPath).mtimeMs,
      };
    }
    if (fs.existsSync(gzPath)) {
      return {
        data: JSON.parse(gunzipSync(fs.readFileSync(gzPath)).toString('utf-8')),
        mtimeMs: fs.statSync(gzPath).mtimeMs,
      };
    }
  } catch {
    return null;
  }
  return null;
}

interface OpenWotDataset {
  version: string;
  mtimeMs: number;
  byTag: Map<string, { tag: string; doc?: string; cssVars?: CssVarData[]; demos?: DemoData[] }>;
}

const datasetCache = new Map<string, { mtimeMs: number; dataset: OpenWotDataset }>();

function resolveDataFilePath(basePath: string): string | null {
  if (fs.existsSync(`${basePath}.json`)) {
    return `${basePath}.json`;
  }
  if (fs.existsSync(`${basePath}.json.gz`)) {
    return `${basePath}.json.gz`;
  }
  return null;
}

function hasBase(dir: string, baseName: string): boolean {
  return (
    fs.existsSync(path.join(dir, `${baseName}.json`)) ||
    fs.existsSync(path.join(dir, `${baseName}.json.gz`))
  );
}

function highestBundledVersion(dir: string, kind: 'v2' | 'vx'): string | null {
  const versionsFile = readJsonMaybeGz(path.join(dir, 'versions'));
  const data = versionsFile?.data as
    | { v2?: Record<string, string>; x?: Record<string, string> }
    | undefined;
  const map = kind === 'v2' ? data?.v2 : data?.x;
  if (!map) {
    return null;
  }
  const list = Object.values(map).filter((v) => parseSemver(v));
  list.sort(compareSemver);
  return list.length ? list[list.length - 1] : null;
}

function chooseBaseName(dir: string, kind: 'v2' | 'vx', projectVersion?: string): string | null {
  const project = cleanVersion(projectVersion);
  if (kind === 'v2') {
    if (project && hasBase(dir, `v${project}`)) {
      return `v${project}`;
    }
    if (hasBase(dir, 'v2')) {
      return 'v2';
    }
    const highest = highestBundledVersion(dir, 'v2');
    return highest && hasBase(dir, `v${highest}`) ? `v${highest}` : null;
  }
  if (project && hasBase(dir, `x-${project}`)) {
    return `x-${project}`;
  }
  if (hasBase(dir, 'x')) {
    return 'x';
  }
  const highest = highestBundledVersion(dir, 'vx');
  return highest && hasBase(dir, `x-${highest}`) ? `x-${highest}` : null;
}

function loadOpenWotDataset(
  dir: string,
  kind: 'v2' | 'vx',
  projectVersion?: string
): OpenWotDataset | null {
  const baseName = chooseBaseName(dir, kind, projectVersion);
  if (!baseName) {
    return null;
  }
  const filePath = resolveDataFilePath(path.join(dir, baseName));
  if (!filePath) {
    return null;
  }
  let fileMtime: number;
  try {
    fileMtime = fs.statSync(filePath).mtimeMs;
  } catch {
    return null;
  }
  const cached = datasetCache.get(filePath);
  if (cached && cached.mtimeMs === fileMtime) {
    return cached.dataset;
  }

  const parsed = readJsonMaybeGz(path.join(dir, baseName));
  if (!parsed) {
    return null;
  }
  const raw = parsed.data as {
    version?: string;
    components?: Array<{ tag?: string; doc?: string; cssVars?: CssVarData[]; demos?: DemoData[] }>;
  };
  if (!raw || !Array.isArray(raw.components)) {
    return null;
  }
  const byTag = new Map<string, { tag: string; doc?: string; cssVars?: CssVarData[]; demos?: DemoData[] }>();
  for (const component of raw.components) {
    if (component && typeof component.tag === 'string') {
      byTag.set(component.tag, {
        tag: component.tag,
        doc: component.doc,
        cssVars: component.cssVars,
        demos: component.demos,
      });
    }
  }
  const dataset: OpenWotDataset = {
    version: String(raw.version || 'unknown'),
    mtimeMs: parsed.mtimeMs,
    byTag,
  };
  datasetCache.set(filePath, { mtimeMs: parsed.mtimeMs, dataset });
  return dataset;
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
 * 构造一个以外部数据集（CLI）为文档来源的 DocSource：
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
 * 解析数据来源：
 * - v1：始终内置（open-wot 无 v1 数据）
 * - v2/vx：若检测到 open-wot 数据且版本 >= 内置文档版本，则用 open-wot 的 doc；
 *          否则回退内置，保证任何异常情况下都能工作。
 */
export function createDocSource(options: {
  extensionPath: string;
  version: LibraryVersion;
  builtinPackageVersion: string;
  projectVersion?: string;
  /** 显式传入的外部数据源（如用户同意使用 CLI 数据）。存在时优先于磁盘 open-wot / 内置。 */
  externalDataset?: ExternalDataset | null;
  /** 强制只用内置数据（忽略磁盘 open-wot 数据）。用于用户选择「仅内置」模式。 */
  preferBuiltinOnly?: boolean;
}): DocSource {
  const { extensionPath, version, builtinPackageVersion, projectVersion, externalDataset } = options;
  const builtinSig = `builtin:${version}:${builtinPackageVersion}`;

  if (version === 'v1') {
    return {
      kind: 'builtin',
      dataVersion: builtinPackageVersion,
      signature: builtinSig,
      getDoc: (config) => builtinGetDoc(extensionPath, version, config),
      getExtras: () => null,
    };
  }

  // 用户显式选择的外部数据源（CLI）：直接使用，不再做版本比较（CLI 已按项目版本自动解析）。
  if (externalDataset && externalDataset.kind === 'cli' && externalDataset.byTag.size > 0) {
    return createExternalSource(externalDataset, extensionPath, version);
  }

  // 用户明确选择「仅内置」：跳过磁盘 open-wot 数据。
  if (options.preferBuiltinOnly) {
    return {
      kind: 'builtin',
      dataVersion: builtinPackageVersion,
      signature: builtinSig,
      getDoc: (config) => builtinGetDoc(extensionPath, version, config),
      getExtras: () => null,
    };
  }

  const dir = resolveOpenWotDataDir();
  const dataset = dir ? loadOpenWotDataset(dir, version, projectVersion) : null;

  // 选择最贴近项目 wot-ui 版本的数据源：open-wot 的版本快照通常比内置更精准
  let useOpenWot = false;
  if (dataset) {
    const datasetV = parseSemver(dataset.version);
    const builtinV = parseSemver(builtinPackageVersion);
    const projectV = parseSemver(projectVersion || '');
    if (datasetV && projectV) {
      const datasetDistance = semverDistance(datasetV, projectV);
      const builtinDistance = builtinV ? semverDistance(builtinV, projectV) : Number.POSITIVE_INFINITY;
      useOpenWot =
        datasetDistance < builtinDistance ||
        (datasetDistance === builtinDistance && compareSemver(dataset.version, builtinPackageVersion) >= 0);
    } else {
      useOpenWot = !builtinV || compareSemver(dataset.version, builtinPackageVersion) >= 0;
    }
  }

  if (dataset && useOpenWot) {
    return {
      kind: 'openwot',
      dataVersion: dataset.version,
      signature: `openwot:${version}:${dataset.version}:${Math.round(dataset.mtimeMs)}`,
      getDoc: (config) => {
        const parseName = config.docSource || config.tag.replace(/^wd-/, '');
        const candidates = [`wd-${parseName}`, config.tag];
        for (const tag of candidates) {
          const component = dataset.byTag.get(tag);
          if (component?.doc) {
            return { doc: component.doc, docFile: parseName };
          }
        }
        // open-wot 缺该组件（如个别子组件）时回退内置 md
        return builtinGetDoc(extensionPath, version, config);
      },
      getExtras: (config) => {
        const parseName = config.docSource || config.tag.replace(/^wd-/, '');
        for (const tag of [`wd-${parseName}`, config.tag]) {
          const component = dataset.byTag.get(tag);
          if (component) {
            return { cssVars: component.cssVars, demos: component.demos };
          }
        }
        return null;
      },
    };
  }

  return {
    kind: 'builtin',
    dataVersion: builtinPackageVersion,
    signature: builtinSig,
    getDoc: (config) => builtinGetDoc(extensionPath, version, config),
    getExtras: () => null,
  };
}

/** 列出数据目录中可用的 v2 / X 版本快照（升序）。 */
export function listSnapshotVersions(kind: 'v2' | 'vx'): string[] {
  const dir = resolveOpenWotDataDir();
  if (!dir) {
    return [];
  }
  let files: string[];
  try {
    files = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const re = kind === 'v2' ? /^v(\d+\.\d+\.\d+)\.json(?:\.gz)?$/ : /^x-(\d+\.\d+\.\d+)\.json(?:\.gz)?$/;
  const versions = new Set<string>();
  for (const file of files) {
    const match = file.match(re);
    if (match) {
      versions.add(match[1]);
    }
  }
  return [...versions].sort(compareSemver);
}

/** 读取指定版本快照为可比较的数据集（组件 tag → props / events / slots / cssVars）。 */
export function loadVersionSnapshot(kind: 'v2' | 'vx', version: string): VersionDataset | null {
  const dir = resolveOpenWotDataDir();
  if (!dir) {
    return null;
  }
  const baseName = kind === 'v2' ? `v${version}` : `x-${version}`;
  const parsed = readJsonMaybeGz(path.join(dir, baseName));
  if (!parsed) {
    return null;
  }
  const raw = parsed.data as {
    components?: Array<{
      tag?: string;
      props?: PropData[];
      events?: EventData[];
      slots?: SlotData[];
      cssVars?: CssVarData[];
    }>;
  };
  if (!raw || !Array.isArray(raw.components)) {
    return null;
  }
  const dataset: VersionDataset = new Map<string, SnapshotComponent>();
  for (const component of raw.components) {
    if (component && typeof component.tag === 'string') {
      dataset.set(component.tag, {
        tag: component.tag,
        props: component.props ?? [],
        events: component.events ?? [],
        slots: component.slots ?? [],
        cssVars: component.cssVars ?? [],
      });
    }
  }
  return dataset;
}
