import type { CssVarData, DemoData } from '../../types/component';
import { getComponentsJson, isExactVersion, type Runner, type WotLibrary } from '../wot-cli';

export type { WotLibrary } from '../wot-cli';

/**
 * 一处可用的组件结构化数据（来自 Open Wot / CLI）。
 * 只保留插件会用到的字段：doc（Markdown 原文）+ cssVars / demos（结构化补充）。
 * props / events / slots 仍由现有 MarkdownParser 从 doc 解析，保证与内置路径一致。
 */
export interface ExternalComponent {
  tag: string;
  doc?: string;
  cssVars?: CssVarData[];
  demos?: DemoData[];
}

/** 外部数据源（当前仅 CLI）。供 doc-source 统一消费。 */
export interface ExternalDataset {
  kind: 'cli';
  /** 数据版本（通常为项目 wot-ui 版本），用于展示与缓存签名。 */
  version: string;
  /** 缓存失效签名：来源 + 版本 + 组件数等。 */
  signature: string;
  byTag: Map<string, ExternalComponent>;
}

export type CliComponent = ExternalComponent;

export interface CliDataset extends ExternalDataset {
  /** CLI 自身版本（未知时为空串）。 */
  cliVersion: string;
  library: WotLibrary;
}

function normalizeCssVars(value: unknown): CssVarData[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const list: CssVarData[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (typeof raw.name !== 'string' || !raw.name) {
      continue;
    }
    list.push({
      name: raw.name,
      defaultValue: typeof raw.defaultValue === 'string' ? raw.defaultValue : undefined,
      description: typeof raw.description === 'string' ? raw.description : '',
      token: typeof raw.token === 'string' ? raw.token : undefined,
    });
  }
  return list.length ? list : undefined;
}

function normalizeDemos(value: unknown): DemoData[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const list: DemoData[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (typeof raw.code !== 'string' || !raw.code) {
      continue;
    }
    list.push({
      name: typeof raw.name === 'string' ? raw.name : '',
      title: typeof raw.title === 'string' ? raw.title : '',
      description: typeof raw.description === 'string' ? raw.description : '',
      code: raw.code,
    });
  }
  return list.length ? list : undefined;
}

/**
 * 解析 `wot list --format json` 的 stdout。
 * 结构为 `{ components: ComponentMeta[] }`；无法解析或结构不符时返回 null。
 */
export function parseListOutput(stdout: string): CliComponent[] | null {
  let json: unknown;
  try {
    json = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!json || typeof json !== 'object') {
    return null;
  }
  const components = (json as { components?: unknown }).components;
  if (!Array.isArray(components)) {
    return null;
  }
  const result: CliComponent[] = [];
  const seen = new Set<string>();
  for (const item of components) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (typeof raw.tag !== 'string' || !raw.tag || seen.has(raw.tag)) {
      continue;
    }
    seen.add(raw.tag);
    result.push({
      tag: raw.tag,
      doc: typeof raw.doc === 'string' ? raw.doc : undefined,
      cssVars: normalizeCssVars(raw.cssVars),
      demos: normalizeDemos(raw.demos),
    });
  }
  return result;
}

/** 由已解析的组件列表构建 CLI 数据集（含缓存签名）。 */
export function buildCliDataset(
  components: CliComponent[],
  options: { version: string; cliVersion: string; library: WotLibrary }
): CliDataset {
  const byTag = new Map<string, ExternalComponent>();
  for (const component of components) {
    byTag.set(component.tag, component);
  }
  const version = options.version || 'unknown';
  const cliVersion = options.cliVersion || 'unknown';
  const signature = `cli:${options.library}:${version}:${cliVersion}:${byTag.size}`;
  return {
    kind: 'cli',
    version,
    signature,
    byTag,
    cliVersion: options.cliVersion,
    library: options.library,
  };
}

/**
 * 拉取全量组件数据并构建数据集：命令执行交给 wot-cli，这里只做解析与映射。
 * 未安装 / 超时 / 输出非法 / 不支持时返回 null（上层回退）。
 */
export async function loadCliDataset(options: {
  cwd: string;
  library: WotLibrary;
  projectVersion?: string;
  cliVersion?: string;
  command?: string;
  timeoutMs?: number;
  runner?: Runner;
}): Promise<CliDataset | null> {
  const exact = options.projectVersion && isExactVersion(options.projectVersion)
    ? options.projectVersion
    : undefined;
  const fetch = (version: string | undefined): Promise<string | null> =>
    getComponentsJson({
      cwd: options.cwd,
      library: options.library,
      version,
      command: options.command,
      timeoutMs: options.timeoutMs,
      runner: options.runner,
    });

  // 优先级：精确版本可用 → 用该版本；否则退回 latest。
  let usedLatest = false;
  let stdout = exact ? await fetch(exact) : null;
  if (!stdout) {
    usedLatest = true;
    stdout = await fetch('latest');
  }
  if (!stdout) {
    return null;
  }
  const components = parseListOutput(stdout);
  if (!components || components.length === 0) {
    return null;
  }
  return buildCliDataset(components, {
    version: usedLatest ? 'latest' : (exact as string),
    cliVersion: options.cliVersion ?? '',
    library: options.library,
  });
}
