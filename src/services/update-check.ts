import * as vscode from 'vscode';
import * as fs from 'fs';
import * as https from 'https';
import * as os from 'os';
import * as path from 'path';
import { WotUIVersionDetector } from './detector/version-detector';
import { getCliVersion, supportsLibraryOption } from './wot-cli';
import { packageVersion as v1PackageVersion } from '../version_comp_map/v1';
import { packageVersion as v2PackageVersion } from '../version_comp_map/v2';
import { packageVersion as vxPackageVersion } from '../version_comp_map/vx';

const CONFIG_SECTION = 'wot-ui-intellisense';
const PACKAGE_NAME = '@wot-ui/cli';
const DEFAULT_REGISTRY = 'https://registry.npmjs.org';
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 1500;
const STATE_KEY = 'wotUiCli.updateCheck';
const SUGGEST_STATE_KEY = 'wotUiCli.installSuggestionShown';

interface UpdateCheckState {
  checkedAt?: number;
  latestVersion?: string;
  notifiedVersion?: string;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
}

function parseSemver(version: string): ParsedSemver | null {
  const match = version.trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([^+]+))?/);
  if (!match) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4],
  };
}

/** 返回 latest 是否比 installed 新（installed 无法解析时视为不需要更新）。 */
export function isNewerVersion(latest: string, installed: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(installed);
  if (!a || !b) {
    return false;
  }
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (a[key] !== b[key]) {
      return a[key] > b[key];
    }
  }
  // 主版本相同时，正式版优于预发布版
  if (!a.prerelease && b.prerelease) {
    return true;
  }
  return false;
}

/** 内置文档版本是否落后于项目安装的 wot-ui 版本（无法解析时视为不落后，避免打扰）。 */
function isBuiltinBehind(builtinVersion: string, projectVersion: string): boolean {
  const builtin = parseSemver(builtinVersion);
  const project = parseSemver(projectVersion);
  if (!builtin || !project) {
    return false;
  }
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (builtin[key] !== project[key]) {
      return builtin[key] < project[key];
    }
  }
  return false;
}

function getBuiltinPackageVersion(version: 'v1' | 'v2' | 'vx'): string {
  if (version === 'v1') {
    return v1PackageVersion;
  }
  if (version === 'vx') {
    return vxPackageVersion;
  }
  return v2PackageVersion;
}

function readVersionFromPackageJson(pkgPath: string): string | null {
  try {
    if (!fs.existsSync(pkgPath)) {
      return null;
    }
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: string };
    return pkg.version ? String(pkg.version) : null;
  } catch {
    return null;
  }
}

function globalCandidateDirs(): string[] {
  const dirs: string[] = [];
  const appData = process.env.APPDATA;
  if (appData) {
    dirs.push(path.join(appData, 'npm', 'node_modules'));
  }
  // Volta 管理的全局包不在普通 npm 目录：包体在 tools/image/packages（及 tools/shared），
  // 可执行 shim 在 Volta\bin。这里补上包体目录，才能识别 Volta 安装的 @wot-ui/cli。
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    dirs.push(
      path.join(localAppData, 'Volta', 'tools', 'image', 'packages'),
      path.join(localAppData, 'Volta', 'tools', 'shared')
    );
  }
  dirs.push(
    path.join(os.homedir(), '.npm-global', 'lib', 'node_modules'),
    path.join(os.homedir(), '.volta', 'tools', 'image', 'packages'),
    '/usr/local/lib/node_modules',
    '/usr/lib/node_modules'
  );
  return dirs;
}

export interface InstalledCli {
  version: string;
  /** 命中的 @wot-ui/cli/package.json 绝对路径（仅用于展示/调试）。 */
  path: string;
}

/**
 * 尽力探测用户已安装的 @wot-ui/cli（含版本与 package.json 路径）：
 * 1) 工作区内（含向上查找）node_modules
 * 2) 常见全局安装目录
 * 找不到返回 null。
 */
export function findInstalledCli(): InstalledCli | null {
  const roots = (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
  for (const root of roots) {
    let dir = path.resolve(root);
    for (let depth = 0; depth < 64; depth++) {
      const pkgPath = path.join(dir, 'node_modules', '@wot-ui', 'cli', 'package.json');
      const version = readVersionFromPackageJson(pkgPath);
      if (version) {
        return { version, path: pkgPath };
      }
      const parent = path.dirname(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  }

  for (const base of globalCandidateDirs()) {
    const pkgPath = path.join(base, '@wot-ui', 'cli', 'package.json');
    const version = readVersionFromPackageJson(pkgPath);
    if (version) {
      return { version, path: pkgPath };
    }
  }
  return null;
}

/**
 * 尽力探测用户已安装的 @wot-ui/cli 版本：
 * 1) 工作区内（含向上查找）node_modules
 * 2) 常见全局安装目录
 * 找不到返回 null（避免对纯内置数据用户打扰）。
 */
export function findInstalledCliVersion(): string | null {
  return findInstalledCli()?.version ?? null;
}

function fetchLatestVersion(registry: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const url = `${registry.replace(/\/+$/, '')}/@wot-ui%2Fcli/latest`;
    let settled = false;
    const done = (value?: string): void => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    try {
      const req = https.get(
        url,
        { headers: { accept: 'application/json', 'user-agent': 'wot-ui-intellisense update-check' } },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            done(undefined);
            return;
          }
          let body = '';
          res.setEncoding('utf-8');
          res.on('data', (chunk) => {
            body += chunk;
          });
          res.on('end', () => {
            try {
              const json = JSON.parse(body) as { version?: string };
              done(typeof json.version === 'string' ? json.version : undefined);
            } catch {
              done(undefined);
            }
          });
        }
      );
      req.on('error', () => done(undefined));
      req.setTimeout(TIMEOUT_MS, () => {
        req.destroy();
        done(undefined);
      });
    } catch {
      done(undefined);
    }
  });
}

function isUpdateCheckDisabled(): boolean {
  const enabled =
    vscode.workspace.getConfiguration(CONFIG_SECTION).get<boolean>('updateCheck.enable', true) ?? true;
  if (!enabled) {
    return true;
  }
  const env = process.env;
  return env.WOT_DISABLE_UPDATE_CHECK === '1' || env.NO_UPDATE_NOTIFIER === '1';
}

function isSuggestInstallDisabled(): boolean {
  return (
    vscode.workspace.getConfiguration(CONFIG_SECTION).get<boolean>('suggestCliInstall.enable', true) ??
    true
  ) === false;
}

function isWotProject(): boolean {
  try {
    return WotUIVersionDetector.getInstance().hasAnyWotReference();
  } catch {
    return false;
  }
}

/**
 * 未安装 CLI 时，在 wot-ui 项目里只提示一次，推荐安装 Open Wot。
 * 用 workspaceState 按项目记录，已提示过则不再打扰。
 */
async function maybeSuggestCliInstall(context: vscode.ExtensionContext): Promise<void> {
  if (context.workspaceState.get<boolean>(SUGGEST_STATE_KEY, false)) {
    return;
  }
  if (!isWotProject()) {
    return;
  }

  // 仅在"内置数据落后于项目 wot-ui 版本"时才建议；v1 无 open-wot 数据，不推荐。
  let projectVersion = '';
  try {
    const info = await WotUIVersionDetector.getInstance().getVersionInfo();
    if (info.version === 'v1') {
      return;
    }
    const builtinVersion = getBuiltinPackageVersion(info.version);
    projectVersion = info.packageVersion;
    if (!isBuiltinBehind(builtinVersion, projectVersion)) {
      return;
    }
  } catch {
    return;
  }

  // 先落标记，保证同一项目只弹一次（无论用户是否点了按钮）
  await context.workspaceState.update(SUGGEST_STATE_KEY, true);

  const installCommand = `npm install -g ${PACKAGE_NAME}@latest`;
  const choice = await vscode.window.showInformationMessage(
    `检测到项目使用 wot-ui ${projectVersion}，内置文档较旧。建议安装 Open Wot CLI 获取最新组件数据与 AI 开发支持。`,
    '复制安装命令',
    '不再提示'
  );

  if (choice === '复制安装命令') {
    await vscode.env.clipboard.writeText(installCommand);
    vscode.window.showInformationMessage(`已复制：${installCommand}`);
  }
}

/**
 * X 项目 + 旧版 CLI（不支持 --library）：数据侧会给出更明确的“不支持 X，请升级”提示，
 * 这里不再重复弹通用“有新版本”，避免同一个意思弹两次。
 */
async function cliCannotServeXData(root?: string): Promise<boolean> {
  if (!root) {
    return false;
  }
  try {
    const info = await WotUIVersionDetector.getInstance().getVersionInfo();
    if (info.version !== 'vx') {
      return false;
    }
    return !(await supportsLibraryOption(root));
  } catch {
    return false;
  }
}

/**
 * 激活时调用：若检测到本地安装了 @wot-ui/cli，且 npm 上有更新，弹一次提醒。
 * 全程异步、静默失败、24h 内不重复请求、同一新版本只提醒一次。
 */
export async function checkCliUpdate(context: vscode.ExtensionContext): Promise<void> {
  // 用命令（`wot -V`）优先探测，兼容 Volta / pnpm 等非标准全局目录；
  // 命令不可用再回退到目录扫描。这样与「数据源检测」保持一致。
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const installedVersion = (root ? await getCliVersion(root) : null) ?? findInstalledCliVersion();
  if (!installedVersion) {
    // 没装：在 wot-ui 项目里最多提示一次安装建议
    if (!isSuggestInstallDisabled()) {
      await maybeSuggestCliInstall(context);
    }
    return;
  }
  // 已安装但当前项目不是 Wot UI 项目：不查新，避免无关项目被打扰
  if (!isWotProject()) {
    return;
  }
  if (isUpdateCheckDisabled()) {
    return;
  }

  const state = context.globalState.get<UpdateCheckState>(STATE_KEY, {});
  const now = Date.now();

  let latestVersion = state.latestVersion;
  if (!state.checkedAt || now - state.checkedAt > CHECK_INTERVAL_MS) {
    latestVersion = await fetchLatestVersion(
      process.env.npm_config_registry || DEFAULT_REGISTRY
    );
    await context.globalState.update(STATE_KEY, {
      ...state,
      checkedAt: now,
      latestVersion: latestVersion ?? state.latestVersion,
    });
  }

  if (!latestVersion || !isNewerVersion(latestVersion, installedVersion)) {
    return;
  }
  if (state.notifiedVersion === latestVersion) {
    return;
  }

  // X + 旧 CLI：把提示交给数据源侧（更具体），这里只记录避免下次重复。
  if (await cliCannotServeXData(root)) {
    await context.globalState.update(STATE_KEY, {
      ...state,
      checkedAt: now,
      latestVersion,
      notifiedVersion: latestVersion,
    });
    return;
  }

  // 同一新版本只提醒一次，避免每次激活都弹窗
  await context.globalState.update(STATE_KEY, {
    ...state,
    checkedAt: now,
    latestVersion,
    notifiedVersion: latestVersion,
  });

  const updateCommand = `npm install -g ${PACKAGE_NAME}@latest`;
  const choice = await vscode.window.showInformationMessage(
    `Open Wot 有新版本 ${latestVersion}（当前 ${installedVersion}），更新后可获得最新组件数据。`,
    '复制更新命令',
    '查看更新说明'
  );

  if (choice === '复制更新命令') {
    await vscode.env.clipboard.writeText(updateCommand);
    vscode.window.showInformationMessage(`已复制：${updateCommand}`);
  } else if (choice === '查看更新说明') {
    const url = 'https://www.npmjs.com/package/@wot-ui/cli?activeTab=versions';
    await vscode.env.openExternal(vscode.Uri.parse(url));
  }
}
