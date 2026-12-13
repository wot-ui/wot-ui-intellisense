import { exec } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Wot UI CLI（`wot`）统一封装层。
 *
 * 约定：**插件里所有对 wot CLI 的调用都必须经过本文件**。
 * 子命令、参数、二进制名、输出解析相关的命令细节都集中在这里维护，
 * 以后升级 / 替换 CLI 只需改动本文件，避免命令散落在各处难以管理。
 */

/** 组件库：wot-ui（ui）与 uni-app x（x）。 */
export type WotLibrary = 'ui' | 'x';

export interface WotRunResult {
  code: number;
  stdout: string;
  stderr: string;
  /** 进程级别的错误标记（如 ENOENT / timeout），普通非零退出则留空。 */
  spawnError?: string;
}

/** 可注入的命令执行器（测试用；默认走真实 spawn）。 */
export type Runner = (args: string[]) => Promise<WotRunResult>;

export interface WotRunOptions {
  cwd: string;
  command?: string;
  timeoutMs?: number;
  maxBufferBytes?: number;
}

const EXACT_VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export function isExactVersion(value: string | undefined): boolean {
  return !!value && EXACT_VERSION_RE.test(value);
}

/**
 * wot CLI 命令清单（唯一需要随 CLI 变更的地方）。
 * 只放「命令形态」，不放执行细节。
 */
export const WOT_CLI = {
  /** 可执行文件名（PATH / node_modules/.bin 中查找）。 */
  bin: 'wot',
  /** 查询 CLI 自身版本。 */
  versionArgs: ['-V'],
  /** 查询 `list` 子命令帮助（用于探测是否支持 `--library`）。 */
  listHelpArgs: ['list', '--help'],
  /** `wot doctor --format json` 参数；组件库显式传入，避免 auto 在 ui/x 混合项目里歧义报错。 */
  doctorArgs(options?: { library?: WotLibrary }): string[] {
    const args = ['doctor', '--format', 'json'];
    if (options?.library) {
      args.push('--library', options.library);
    }
    return args;
  },
  /** 一键接入命令（仅用于展示 / 复制，不直接执行）。 */
  agentInitCommand:
    'wot agent init --client vscode --scope project --with mcp,skill,instructions --yes',
  /** `wot list --format json` 参数。 */
  listArgs(options: {
    library?: WotLibrary;
    version?: string;
    includeLibrary?: boolean;
  }): string[] {
    const args = ['list', '--format', 'json'];
    if (options.includeLibrary !== false && options.library) {
      args.push('--library', options.library);
    }
    // 精确版本或显式 latest 都传给 CLI；无版本时交给 CLI 自行判断。
    if (options.version && (isExactVersion(options.version) || options.version === 'latest')) {
      args.push('--version', options.version);
    }
    return args;
  },
};

/** 参数按需加引号，兼容含空格的绝对路径（如 node.exe / Program Files）。 */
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
 * 定位可执行的 wot：优先工作区（含向上）node_modules/.bin，回退 PATH 的 `wot`。
 */
export function resolveWotExecutable(workspaceRoot: string): string {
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
  return WOT_CLI.bin;
}

/**
 * 执行一条 wot 命令（不联网、不全局安装）。通过 shell 执行以兼容 Windows 的 `wot.cmd`。
 */
export function runWot(args: string[], options: WotRunOptions): Promise<WotRunResult> {
  const command =
    options.command && options.command.trim() ? options.command.trim() : resolveWotExecutable(options.cwd);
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

/** 探测本机可用的 wot CLI 版本（`wot -V`），不可用时返回 null。 */
export async function getCliVersion(
  cwd: string,
  options?: { command?: string; timeoutMs?: number; runner?: Runner }
): Promise<string | null> {
  const runner =
    options?.runner ??
    ((args: string[]) =>
      runWot(args, {
        cwd,
        command: options?.command ?? resolveWotExecutable(cwd),
        timeoutMs: options?.timeoutMs ?? 3000,
      }));
  const result = await runner(WOT_CLI.versionArgs);
  if (result.code !== 0) {
    return null;
  }
  const match = result.stdout.match(/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/);
  return match ? match[1] : null;
}

const librarySupportCache = new Map<string, boolean>();

/**
 * 清空 `--library` 支持探测缓存。
 * CLI 可能被原地升级（如同一路径的 Volta shim 指向新版本），此时旧缓存会误判，
 * 在升级提醒 / 重置状态后调用以强制重新探测。
 */
export function clearLibrarySupportCache(): void {
  librarySupportCache.clear();
}

/**
 * 判断当前 CLI 的 `list` 是否支持 `--library`（X / uni-app x 数据必需）。
 * 旧版 CLI（如 1.1.0）没有该参数，X 数据无法获取，应提示升级。
 */
export async function supportsLibraryOption(
  cwd: string,
  options?: { command?: string; runner?: Runner; cliVersion?: string }
): Promise<boolean> {
  const command = options?.command ?? resolveWotExecutable(cwd);
  // 缓存键包含 CLI 版本：版本变化（尤其是原地升级到支持 --library 的新版）时自动失效。
  const cacheKey = `${command}@@${options?.cliVersion ?? ''}`;
  const cached = librarySupportCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }
  const runner =
    options?.runner ??
    ((args: string[]) => runWot(args, { cwd, command, timeoutMs: 3000 }));
  const result = await runner(WOT_CLI.listHelpArgs);
  const text = `${result.stdout}\n${result.stderr}`.toLowerCase();
  const supported = result.code === 0 && text.includes('--library');
  librarySupportCache.set(cacheKey, supported);
  return supported;
}

function looksLikeUnknownLibrary(result: WotRunResult): boolean {
  const text = `${result.stderr}\n${result.stdout}`.toLowerCase();
  return (
    text.includes('--library') &&
    (text.includes('unknown option') ||
      text.includes('unknown argument') ||
      text.includes('unknown flag'))
  );
}

/**
 * 拉取 `wot list --format json` 的原始输出（stdout）。失败 / 不支持时返回 null。
 *
 * 兼容性：旧版 CLI 没有 `--library`。此时
 * - v2（ui）：去掉 `--library` 重试一次（旧 CLI 默认就是经典 v2 数据）；
 * - X（x）：直接返回 null（旧 CLI 无 X 数据，绝不能退回经典数据以免误导）。
 */
export async function getComponentsJson(options: {
  cwd: string;
  library: WotLibrary;
  version?: string;
  command?: string;
  timeoutMs?: number;
  runner?: Runner;
}): Promise<string | null> {
  const command = options.command ?? resolveWotExecutable(options.cwd);
  const timeoutMs = options.timeoutMs ?? 8000;
  const runner =
    options.runner ??
    ((args: string[]) => runWot(args, { cwd: options.cwd, command, timeoutMs }));

  let result = await runner(
    WOT_CLI.listArgs({ library: options.library, version: options.version })
  );
  if (result.code !== 0) {
    if (looksLikeUnknownLibrary(result)) {
      if (options.library === 'x') {
        return null;
      }
      result = await runner(
        WOT_CLI.listArgs({
          library: options.library,
          version: options.version,
          includeLibrary: false,
        })
      );
    }
  }
  if (result.code !== 0 || !result.stdout.trim()) {
    return null;
  }
  return result.stdout;
}

/** 运行 `wot doctor --format json`。 */
export function runDoctor(
  cwd: string,
  options?: {
    command?: string;
    timeoutMs?: number;
    maxBufferBytes?: number;
    library?: WotLibrary;
  }
): Promise<WotRunResult> {
  return runWot(WOT_CLI.doctorArgs({ library: options?.library }), {
    cwd,
    command: options?.command ?? resolveWotExecutable(cwd),
    timeoutMs: options?.timeoutMs ?? 20000,
    maxBufferBytes: options?.maxBufferBytes ?? 4 * 1024 * 1024,
  });
}
