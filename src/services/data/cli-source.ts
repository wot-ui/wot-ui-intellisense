import { exec } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import type { CssVarData, DemoData } from '../../types/component';

/** 组件库：wot-ui（ui）与 uni-app x（x）。 */
export type WotLibrary = 'ui' | 'x';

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

export interface WotRunResult {
  code: number;
  stdout: string;
  stderr: string;
  /** 进程级别的错误标记（如 ENOENT / timeout），普通非零退出则留空。 */
  spawnError?: string;
}

export type Runner = (args: string[]) => Promise<WotRunResult>;

/** 参数按需加引号，兼容含空格的绝对路径（如 node.exe）。 */
function quoteArg(value: string): string {
  if (value === '') {
    return '""';
  }
  if (/[\s"]/.test(value)) {
    return `"${value.replace(/"/g, '\\"')}"`;
  }
  return value;
}

/**
 * 在指定目录执行 `wot` 命令（不联网、不全局安装）。
 * 通过 shell 执行，兼容 Windows 的 `wot.cmd` 与 PATH 查找。
 */
export function runWotCommand(
  args: string[],
  options: { cwd: string; command?: string; timeoutMs?: number; maxBufferBytes?: number }
): Promise<WotRunResult> {
  const command = options.command && options.command.trim() ? options.command.trim() : 'wot';
  const line = [command, ...args].map(quoteArg).join(' ');
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxBuffer = options.maxBufferBytes ?? 16 * 1024 * 1024;

  return new Promise((resolve) => {
    exec(
      line,
      { cwd: options.cwd, timeout: timeoutMs, maxBuffer, windowsHide: true },
      (error, stdout, stderr) => {
        let code = 0;
        let spawnError: string | undefined;
        if (error) {
          const errCode = (error as { code?: unknown }).code;
          if (typeof errCode === 'number') {
            code = errCode;
          } else if (errCode === 'ENOENT') {
            code = -1;
            spawnError = 'ENOENT';
          } else if ((error as { killed?: boolean }).killed) {
            code = -1;
            spawnError = 'timeout';
          } else {
            code = 1;
          }
        }
        resolve({
          code,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
          spawnError,
        });
      }
    );
  });
}

/** 定位可执行的 wot：优先工作区（含向上）node_modules/.bin，回退 PATH 的 `wot`。 */
export function resolveWotCommand(workspaceRoot: string): string {
  const binName = process.platform === 'win32' ? 'wot.cmd' : 'wot';
  let dir = path.resolve(workspaceRoot);
  for (let depth = 0; depth < 64; depth++) {
    const bin = path.join(dir, 'node_modules', '.bin', binName);
    try {
      if (fs.existsSync(bin)) {
        return bin;
      }
    } catch {
      // ignore
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return 'wot';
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

/** 探测本机可用的 wot CLI 版本（`wot -V`），不可用时返回 null。 */
export async function probeCliVersion(cwd: string, command?: string): Promise<string | null> {
  const result = await runWotCommand(['-V'], {
    cwd,
    command: command ?? resolveWotCommand(cwd),
    timeoutMs: 2000,
  });
  if (result.code !== 0) {
    return null;
  }
  const match = result.stdout.match(/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/);
  return match ? match[1] : null;
}

const librarySupportCache = new Map<string, boolean>();

/**
 * 判断当前 CLI 的 `list` 是否支持 `--library`（X / uni-app x 数据必需）。
 * 旧版 CLI（如 1.1.0）没有该参数，X 数据无法获取，应提示升级。
 */
export async function supportsLibraryOption(
  cwd: string,
  options?: { command?: string; runner?: Runner }
): Promise<boolean> {
  const command = options?.command ?? resolveWotCommand(cwd);
  const cached = librarySupportCache.get(command);
  if (cached !== undefined) {
    return cached;
  }
  const runner =
    options?.runner ??
    ((args: string[]) => runWotCommand(args, { cwd, command, timeoutMs: 3000 }));
  const result = await runner(['list', '--help']);
  const text = `${result.stdout}\n${result.stderr}`.toLowerCase();
  const supported = result.code === 0 && text.includes('--library');
  librarySupportCache.set(command, supported);
  return supported;
}

function looksLikeUnknownLibrary(result: WotRunResult): boolean {
  const text = `${result.stderr}\n${result.stdout}`.toLowerCase();
  return (
    text.includes('--library') &&
    (text.includes('unknown option') || text.includes('unknown argument') || text.includes('unknown flag'))
  );
}

/**
 * 调用 `wot list --format json` 拉取全量组件数据并构建数据集。
 * 未安装 / 超时 / 输出非法 / 命令不支持时返回 null（上层回退）。
 *
 * 兼容性：旧版 CLI 没有 `--library` 参数。此时
 * - v2（ui）：去掉 `--library` 重试一次（旧 CLI 默认就是经典 v2 数据）；
 * - X（x）：直接返回 null（旧 CLI 无 X 数据，绝不能退回经典数据以免误导）。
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
  const command = options.command ?? resolveWotCommand(options.cwd);
  const timeoutMs = options.timeoutMs ?? 8000;
  const runner =
    options.runner ?? ((args: string[]) => runWotCommand(args, { cwd: options.cwd, command, timeoutMs }));

  const baseArgs = ['list', '--format', 'json'];
  const versionArgs =
    options.projectVersion && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(options.projectVersion)
      ? ['--version', options.projectVersion]
      : [];
  const buildArgs = (withLibrary: boolean): string[] =>
    withLibrary
      ? [...baseArgs, '--library', options.library, ...versionArgs]
      : [...baseArgs, ...versionArgs];

  let result = await runner(buildArgs(true));
  if (result.code !== 0) {
    if (looksLikeUnknownLibrary(result)) {
      if (options.library === 'x') {
        return null;
      }
      result = await runner(buildArgs(false));
    }
  }
  if (result.code !== 0 || !result.stdout.trim()) {
    return null;
  }
  const components = parseListOutput(result.stdout);
  if (!components || components.length === 0) {
    return null;
  }
  return buildCliDataset(components, {
    version: options.projectVersion ?? 'unknown',
    cliVersion: options.cliVersion ?? '',
    library: options.library,
  });
}
