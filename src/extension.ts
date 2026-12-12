import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { registerAll } from './providers/index';
import { WotUIVersionDetector } from './services/detector/version-detector';
import { ComponentCacheManager } from './services/cache/cache-manager';
import { CacheInitializer, type InitializeResult } from './services/cache/cache-initializer';
import { ExtensionState } from './services/state';
import { WotUIStatusBar } from './services/status-bar';
import { WotUIDiagnosticProvider } from './providers/diagnostics';
import { checkCliUpdate, findInstalledCliVersion } from './services/update-check';
import { registerInsertDemoCommand } from './commands/demo-insert';
import { describeSource, formatSnapshot, type VersionSnapshot } from './services/version-snapshot';
import { listSnapshotVersions, loadVersionSnapshot } from './services/data/doc-source';
import type { ExternalDataset } from './services/data/cli-source';
import { loadCliDataset, type CliDataset } from './services/data/cli-source';
import {
  WOT_CLI,
  clearLibrarySupportCache,
  getCliVersion,
  runDoctor,
  supportsLibraryOption,
} from './services/wot-cli';
import type { CssVarProvider } from './providers/css-var-provider';
import { diffDatasets, formatDiffReport } from './services/version-diff';
import { parseDoctorReport, formatDoctorMarkdown } from './services/open-wot-doctor';
import { clearComponentCaches, resetCliState } from './services/reset-state';
import {
  detectMcpConfigured,
  detectSkillInstalled,
  summarizeOpenWotStatus,
} from './services/open-wot-status';

const CONFIG_SECTION = 'wot-ui-intellisense';
const PACKAGE_JSON_GLOB = '**/package.json';
const RESYNC_DEBOUNCE_MS = 400;

type DataSourceMode = 'auto' | 'cli' | 'builtin';
/** workspaceState 键：记录用户是否同意使用 Open Wot CLI 数据（每项目一次）。 */
const DATA_SOURCE_CONSENT_KEY = 'wotUiCli.dataSourceConsent';
/** workspaceState 键：记录是否已提示过「CLI 无法提供当前组件线数据」的一次性提醒。 */
const DATA_SOURCE_UNAVAILABLE_KEY = 'wotUiCli.dataUnavailableNotice';

function readDataSourceMode(): DataSourceMode {
  const value = vscode.workspace
    .getConfiguration(CONFIG_SECTION)
    .get<string>('dataSource.mode', 'auto');
  return value === 'cli' || value === 'builtin' ? value : 'auto';
}

function dataSourceModeLabel(mode: DataSourceMode): string {
  if (mode === 'cli') {
    return 'Open Wot CLI 数据';
  }
  if (mode === 'builtin') {
    return '仅内置数据';
  }
  return '自动（推荐）';
}

function readEnabled(): boolean {
  return vscode.workspace.getConfiguration(CONFIG_SECTION).get<boolean>('enable', true) ?? true;
}

export async function activate(context: vscode.ExtensionContext) {
  console.log('🚀 Wot UI IntelliSense 插件已激活!');

  const state = ExtensionState.getInstance();
  state.setEnabled(readEnabled());

  const cacheManager = ComponentCacheManager.getInstance(context);
  const versionDetector = WotUIVersionDetector.getInstance();
  const initializer = new CacheInitializer(context);
  const statusBar = new WotUIStatusBar();
  context.subscriptions.push(statusBar);

  registerInsertDemoCommand(context, cacheManager);

  // ===== 数据源（内置 / 磁盘 open-wot / CLI）状态 =====
  let cssVarProvider: CssVarProvider | undefined;
  let diagnosticsRef: WotUIDiagnosticProvider | undefined;
  const cliDatasets = new Map<'v2' | 'vx', CliDataset>();
  let suppressModeReload = false;

  const workspaceRoot = (): string | null =>
    vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;

  const currentConsent = (): string | undefined =>
    context.workspaceState.get<string>(DATA_SOURCE_CONSENT_KEY);

  /** 当前是否应该使用 CLI 数据：builtin 否；cli 是；auto 仅当用户同意过。 */
  const shouldUseCli = (): boolean => {
    const mode = readDataSourceMode();
    if (mode === 'builtin') {
      return false;
    }
    if (mode === 'cli') {
      return true;
    }
    return currentConsent() === 'granted';
  };

  const externalDatasetFor = (family: 'v1' | 'v2' | 'vx'): ExternalDataset | null => {
    if (family === 'v1' || !shouldUseCli()) {
      return null;
    }
    const dataset = cliDatasets.get(family);
    if (!dataset) {
      return null;
    }
    return {
      kind: 'cli',
      version: dataset.version,
      signature: dataset.signature,
      byTag: dataset.byTag,
    };
  };

  /** 按需加载并缓存某组件线的 CLI 数据集（失败返回 null，不抛错）。 */
  const ensureCliDataset = async (
    family: 'v1' | 'v2' | 'vx',
    projectVersion?: string
  ): Promise<CliDataset | null> => {
    if (family === 'v1') {
      return null;
    }
    const root = workspaceRoot();
    if (!root) {
      return null;
    }
    const library = family === 'vx' ? 'x' : 'ui';
    const existing = cliDatasets.get(family);
    if (existing && (!projectVersion || existing.version === projectVersion)) {
      return existing;
    }
    const cliVersion = (await getCliVersion(root)) ?? findInstalledCliVersion() ?? '';
    const dataset = await loadCliDataset({ cwd: root, library, projectVersion, cliVersion });
    if (dataset) {
      cliDatasets.set(family, dataset);
    }
    return dataset;
  };

  /**
   * 「X 线 + 旧版 CLI（无 --library）」时一次性提示升级。
   * 仅处理 X：v2 有 --library 兼容重试 + 通用更新提示，无需在此重复弹窗。
   */
  const maybeWarnCliDataUnavailable = async (
    family: 'v1' | 'v2' | 'vx',
    cliVersion?: string
  ): Promise<void> => {
    if (family !== 'vx' || cliDatasets.get('vx')) {
      return;
    }
    if (context.workspaceState.get<boolean>(DATA_SOURCE_UNAVAILABLE_KEY, false)) {
      return;
    }
    const version = cliVersion || findInstalledCliVersion() || '';
    await context.workspaceState.update(DATA_SOURCE_UNAVAILABLE_KEY, true);
    const upgradeCommand = 'npm install -g @wot-ui/cli@latest';
    const choice = await vscode.window.showInformationMessage(
      `检测到 Open Wot CLI${version ? ` v${version}` : ''}，但该版本不支持 X（uni-app x）数据，已回退内置文档。升级 CLI 后可启用。`,
      '复制升级命令',
      '查看版本列表'
    );
    if (choice === '复制升级命令') {
      await vscode.env.clipboard.writeText(upgradeCommand);
      vscode.window.showInformationMessage(`已复制：${upgradeCommand}`);
    } else if (choice === '查看版本列表') {
      await vscode.env.openExternal(
        vscode.Uri.parse('https://www.npmjs.com/package/@wot-ui/cli?activeTab=versions')
      );
    }
  };

  /** 初始化结束后在后台执行：按数据源模式检测/询问，并在允许时改用 CLI 数据（不阻塞启动）。 */
  const setupCliDataSource = async (): Promise<void> => {
    const mode = readDataSourceMode();
    if (mode === 'builtin') {
      return;
    }
    const family = state.getActiveVersion();
    const projectVersion = state.getVersionSnapshot()?.projectVersion;
    if (!family || family === 'v1') {
      return;
    }
    const root = workspaceRoot();
    if (!root) {
      return;
    }

    const installedVersion = (await getCliVersion(root)) ?? findInstalledCliVersion();
    if (!installedVersion) {
      // 未安装：交给 checkCliUpdate 的一次性安装建议，不在这里打扰。
      return;
    }

    // X（uni-app x）数据依赖 --library x；旧版 CLI 不支持时无法提供，直接提示升级。
    if (
      family === 'vx' &&
      !(await supportsLibraryOption(root, { cliVersion: installedVersion ?? undefined }))
    ) {
      await maybeWarnCliDataUnavailable(family, installedVersion);
      return;
    }

    let consent = currentConsent();
    if (mode === 'cli') {
      consent = 'granted';
      if (currentConsent() !== 'granted') {
        await context.workspaceState.update(DATA_SOURCE_CONSENT_KEY, 'granted');
      }
    } else if (consent !== 'granted' && consent !== 'denied') {
      const choice = await vscode.window.showInformationMessage(
        `检测到已安装 Open Wot CLI（v${installedVersion}）。是否允许插件读取它的组件数据？` +
          '启用后可获得与本地 wot-ui 版本一致的最新文档、示例与 CSS 变量；不启用则继续使用内置/本地数据。',
        '允许并启用',
        '暂不使用',
        '不再提示'
      );
      if (choice === '允许并启用') {
        consent = 'granted';
        await context.workspaceState.update(DATA_SOURCE_CONSENT_KEY, 'granted');
      } else {
        // 「暂不使用 / 不再提示 / 关闭」都记为拒绝，避免反复打扰；可通过命令重新切换。
        consent = 'denied';
        await context.workspaceState.update(DATA_SOURCE_CONSENT_KEY, 'denied');
        return;
      }
    }

    if (consent !== 'granted') {
      return;
    }

    const dataset = await ensureCliDataset(family, projectVersion);
    if (!dataset) {
      await maybeWarnCliDataUnavailable(family, installedVersion);
      return;
    }
    const current = state.getVersionSnapshot();
    if (current?.source === 'cli' && current.dataVersion === dataset.version) {
      return;
    }
    await sync(true);
  };

  /** 重新按当前模式解析数据源并重建（用于设置/命令切换后）。 */
  const reloadDataSource = async (): Promise<void> => {
    const mode = readDataSourceMode();
    const family = state.getActiveVersion();
    const projectVersion = state.getVersionSnapshot()?.projectVersion;
    if (mode !== 'builtin' && family && family !== 'v1' && shouldUseCli()) {
      await ensureCliDataset(family, projectVersion);
      if (!cliDatasets.get(family as 'v2' | 'vx')) {
        await maybeWarnCliDataUnavailable(family);
      }
    }
    await sync(true);
    cssVarProvider?.invalidate();
    diagnosticsRef?.validateAllOpen();
  };

  /** 记录最近一次数据源快照，并在「数据版本」变化时提示（D-lite）。 */
  const applySnapshot = (
    info: { version: 'v1' | 'v2' | 'vx'; packageVersion: string },
    result: InitializeResult
  ): VersionSnapshot => {
    const prev = state.getVersionSnapshot();
    const snapshot: VersionSnapshot = {
      family: info.version,
      projectVersion: info.packageVersion,
      source: result.source,
      dataVersion: result.dataVersion,
      builtinVersion: result.builtinVersion,
    };
    state.setVersionSnapshot(snapshot);
    if (
      prev &&
      prev.dataVersion &&
      result.source === 'openwot' &&
      prev.dataVersion !== result.dataVersion
    ) {
      void vscode.window.showInformationMessage(
        `Open Wot 数据已更新至 ${result.dataVersion}，已重建组件缓存`
      );
    }
    return snapshot;
  };

  let syncing: Promise<void> | null = null;

  /**
   * 检测版本并确保缓存就绪。
   * - retry=true（激活/手动刷新）：带重试检测并展示「检测中」，避免刚启动误判成 v1
   * - retry=false（watch 后台重检测）：单次快速检测；识别不到且已有版本时保留当前版本，避免误降级/闪烁
   */
  const sync = (forceRebuild = false, retry = true): Promise<void> => {
    if (syncing) { return syncing; }

    syncing = (async () => {
      // 仅激活 / 手动刷新时展示阻塞式「检测中」；后台 watch 重检测静默进行，避免闪烁
      if (retry) {
        state.setDetecting(true);
        statusBar.setDetecting();
      }
      try {
        versionDetector.clearCache();
        // 首次进入且工作区完全没有 Wot 依赖引用时，快速静默退出：
        // 支持 ts/js 激活后，任意前端项目都会触发激活，这里避免无谓的 5 次重试 + 兜底缓存。
        if (!state.getActiveVersion() && !versionDetector.hasAnyWotReference()) {
          statusBar.setUnknown();
          return;
        }
        let info = retry
          ? await versionDetector.detectWithRetry(5, 300)
          : await versionDetector.detectWithRetry(1, 0);
        let usedFallback = false;
        if (!info) {
          // 后台检测（如保存了无关 package.json）识别不到时，保留当前版本，避免误降级/闪烁
          if (!retry && state.getActiveVersion()) {
            return;
          }
          info = versionDetector.getFallbackInfo();
          usedFallback = true;
          console.warn('[wot-ui-intellisense] 未识别到 Wot UI 依赖，暂用 v1 兜底');
        }

        const versionChanged = state.getActiveVersion() !== info.version;

        if (forceRebuild) {
          cacheManager.clearVersionCache(info.version);
        }
        const beforeSnapshot = state.getVersionSnapshot();
        const result = await initializer.initialize(
          info.version,
          retry ? (done, total) => statusBar.setProgress(done, total) : undefined,
          info.packageVersion,
          {
            externalDataset: externalDatasetFor(info.version),
            preferBuiltinOnly: readDataSourceMode() === 'builtin',
          }
        );
        const snapshot = applySnapshot(info, result);
        if (
          !beforeSnapshot ||
          beforeSnapshot.source !== snapshot.source ||
          beforeSnapshot.dataVersion !== snapshot.dataVersion
        ) {
          // 数据来源/版本变化：CSS 变量索引与诊断需要基于新缓存重算
          cssVarProvider?.invalidate();
          diagnosticsRef?.validateAllOpen();
        }

        state.setActiveVersion(info.version);
        if (usedFallback) {
          // 非 Wot 项目 / 未识别依赖：静默隐藏状态栏，避免常驻黄色“未识别依赖”。
          // 仍用兜底版本建立缓存，后续若出现 wd-* 标签，hover/补全依旧可用。
          statusBar.setUnknown();
        } else if (retry || versionChanged) {
          statusBar.setReady(info.version, info.packageVersion, describeSource(snapshot));
        }
        console.log(`✅ Wot UI 就绪: ${info.version}${info.packageVersion ? ` ${info.packageVersion}` : ''}`);
      } catch (error) {
        console.error('[wot-ui-intellisense] 检测/初始化失败:', error);
        statusBar.setError(String(error));
      } finally {
        state.setDetecting(false);
        syncing = null;
      }
    })();

    return syncing;
  };

  /**
   * 按「当前文件 → 向上」解析版本（monorepo 支持）：让当前编辑文件所属子包决定版本。
   * 解析结果按目录缓存，开销极小；只在支持的语言上生效。
   */
  let applyingVersion = false;
  const applyVersionForDocument = async (document?: vscode.TextDocument) => {
    if (!document || state.isDetecting() || applyingVersion) {
      return;
    }
    if (!['vue', 'html', 'uvue', 'typescript', 'javascript'].includes(document.languageId)) {
      return;
    }
    const fsPath = document.uri?.fsPath;
    if (!fsPath) {
      return;
    }
    const info = versionDetector.resolveVersionForPath(fsPath);
    if (!info) {
      return;
    }
    applyingVersion = true;
    try {
      const changed = state.getActiveVersion() !== info.version;
      state.setActiveVersion(info.version);
      const beforeSnapshot = state.getVersionSnapshot();
      const result = await initializer.initialize(info.version, undefined, info.packageVersion, {
        externalDataset: externalDatasetFor(info.version),
        preferBuiltinOnly: readDataSourceMode() === 'builtin',
      });
      const snapshot = applySnapshot(info, result);
      if (changed) {
        statusBar.setReady(info.version, info.packageVersion, describeSource(snapshot));
      }
      if (
        !beforeSnapshot ||
        beforeSnapshot.source !== snapshot.source ||
        beforeSnapshot.dataVersion !== snapshot.dataVersion
      ) {
        cssVarProvider?.invalidate();
        diagnosticsRef?.validateAllOpen();
      }
    } catch (error) {
      console.error('[wot-ui-intellisense] 按文件解析版本失败:', error);
    } finally {
      applyingVersion = false;
    }
  };

  // 命令：开关 & 刷新缓存
  context.subscriptions.push(
    vscode.commands.registerCommand('wot-ui-intellisense.toggleIntellisense', async () => {
      const enabled = !state.isEnabled();
      state.setEnabled(enabled);
      await vscode.workspace
        .getConfiguration(CONFIG_SECTION)
        .update('enable', enabled, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage(`Wot UI IntelliSense 已${enabled ? '启用' : '停用'}`);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('wot-ui-intellisense.refreshComponents', async () => {
      await sync(true);
      vscode.window.showInformationMessage('Wot UI IntelliSense: 组件缓存已刷新');
    })
  );

  // 版本信息：展示「项目 wot-ui × 文档数据 × 内置文档」三方版本与漂移提示（D-lite）
  context.subscriptions.push(
    vscode.commands.registerCommand('wot-ui-intellisense.openVersionInfo', async () => {
      const snapshot = state.getVersionSnapshot();
      if (!snapshot) {
        vscode.window.showInformationMessage('Wot UI: 尚未检测到版本信息');
        return;
      }
      await vscode.window.showInformationMessage(formatSnapshot(snapshot), { modal: true });
    })
  );

  // 版本差异检查：对比两个版本快照（组件 / 属性 / 事件 / 插槽 / CSS 变量的增删改）
  context.subscriptions.push(
    vscode.commands.registerCommand('wot-ui-intellisense.compareVersions', async () => {
      const family = state.getActiveVersion();
      if (!family || family === 'v1') {
        vscode.window.showInformationMessage(
          'Wot UI: 当前为 v1 / 未检测到版本，暂不支持版本差异检查（仅 v2 与 X 有多版本快照）'
        );
        return;
      }
      const kind = family === 'vx' ? 'vx' : 'v2';
      const versions = listSnapshotVersions(kind).reverse();
      if (versions.length < 2) {
        vscode.window.showInformationMessage(
          `Open Wot 数据目录中只有 ${versions.length} 个 ${kind} 版本快照，无法对比（安装/升级 @wot-ui/cli 可获得更多历史版本）`
        );
        return;
      }
      const from = await vscode.window.showQuickPick(versions, { placeHolder: '选择「基准版本」（from）' });
      if (!from) {
        return;
      }
      const to = await vscode.window.showQuickPick(
        versions.filter((v) => v !== from),
        { placeHolder: '选择「目标版本」（to）' }
      );
      if (!to) {
        return;
      }
      const fromData = loadVersionSnapshot(kind, from);
      const toData = loadVersionSnapshot(kind, to);
      if (!fromData || !toData) {
        vscode.window.showErrorMessage('Wot UI: 读取版本快照失败');
        return;
      }
      const diff = diffDatasets(fromData, toData, from, to);
      const document = await vscode.workspace.openTextDocument({
        content: formatDiffReport(diff),
        language: 'markdown',
      });
      await vscode.window.showTextDocument(document, { preview: true });
    })
  );

  // Open Wot 诊断（wot doctor）结果可视化
  context.subscriptions.push(
    vscode.commands.registerCommand('wot-ui-intellisense.openWotDoctor', async () => {
      const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      if (!root) {
        vscode.window.showInformationMessage('Wot UI: 未打开工作区，无法运行 wot doctor');
        return;
      }
      if (!findInstalledCliVersion()) {
        const choice = await vscode.window.showInformationMessage(
          '未检测到 @wot-ui/cli，无法运行 wot doctor。是否接入 Open Wot？',
          '接入 Open Wot',
          '查看文档'
        );
        if (choice === '接入 Open Wot') {
          await vscode.commands.executeCommand('wot-ui-intellisense.setupOpenWot');
        } else if (choice === '查看文档') {
          await vscode.env.openExternal(vscode.Uri.parse('https://github.com/wot-ui/open-wot'));
        }
        return;
      }
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Wot UI: 正在运行 wot doctor…' },
        async () => {
          const activeFamily = state.getActiveVersion();
          const library = activeFamily === 'vx' ? 'x' : activeFamily === 'v2' ? 'ui' : undefined;
          const result = await runDoctor(root, { library });
          const report = parseDoctorReport(result.stdout);
          let content: string;
          if (report) {
            content = formatDoctorMarkdown(report);
          } else {
            const raw = (result.stdout || result.stderr || '').slice(0, 20000);
            content = `# Wot UI Doctor\n\n未能解析 wot doctor 输出，以下为原始输出：\n\n\`\`\`\n${raw}\n\`\`\``;
          }
          const document = await vscode.workspace.openTextDocument({ content, language: 'markdown' });
          await vscode.window.showTextDocument(document, { preview: true });
        }
      );
    })
  );

  // 打开组件文档（hover 里「查看详情文档」按钮触发）
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'wot-ui-intellisense.showComponentDoc',
      async (arg1?: unknown, arg2?: unknown) => {
        let version: string | undefined;
        let docFile: string | undefined;
        if (Array.isArray(arg1)) {
          version = String((arg1 as unknown[])[0] ?? '');
          docFile = String((arg1 as unknown[])[1] ?? '');
        } else if (typeof arg1 === 'string') {
          version = arg1;
          docFile = typeof arg2 === 'string' ? arg2 : undefined;
        } else if (arg1 && typeof arg1 === 'object') {
          const obj = arg1 as { version?: string; docFile?: string };
          version = obj.version;
          docFile = obj.docFile;
        }
        if (!version || !docFile) {
          return;
        }

        const filePath = path.join(
          context.extensionPath,
          'component',
          version,
          `${docFile}.md`
        );
        if (!fs.existsSync(filePath)) {
          vscode.window.showErrorMessage(`未找到文档：${version}/${docFile}.md`);
          return;
        }
        const uri = vscode.Uri.file(filePath);
        try {
          await vscode.commands.executeCommand('markdown.showPreviewToSide', uri);
        } catch {
          await vscode.commands.executeCommand('vscode.open', uri);
        }
      }
    )
  );

  // Open Wot：一键接入（复制 / 终端打开 init 命令）
  context.subscriptions.push(
    vscode.commands.registerCommand('wot-ui-intellisense.setupOpenWot', async () => {
      const command = WOT_CLI.agentInitCommand;
      const choice = await vscode.window.showInformationMessage(
        'Open Wot 接入：将向项目写入 MCP、Skill 与 Instructions，可执行以下命令：',
        '复制命令',
        '在终端打开',
        '查看文档'
      );
      if (choice === '复制命令') {
        await vscode.env.clipboard.writeText(command);
        vscode.window.showInformationMessage(`已复制：${command}`);
      } else if (choice === '在终端打开') {
        const terminal = vscode.window.createTerminal('Open Wot');
        terminal.show();
        terminal.sendText(command, false);
      } else if (choice === '查看文档') {
        await vscode.env.openExternal(
          vscode.Uri.parse('https://github.com/wot-ui/open-wot#-30-秒接入')
        );
      }
    })
  );

  // Open Wot：查看接入状态（CLI / MCP / Skill）
  context.subscriptions.push(
    vscode.commands.registerCommand('wot-ui-intellisense.openWotStatus', async () => {
      const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
      if (!root) {
        vscode.window.showInformationMessage('Open Wot 状态：未打开工作区');
        return;
      }
      const status = {
        cliVersion: findInstalledCliVersion(),
        mcpConfigured: detectMcpConfigured(root),
        skillInstalled: detectSkillInstalled(root),
        workspaceRoot: root,
      };
      vscode.window.showInformationMessage(summarizeOpenWotStatus(status), { modal: true });
    })
  );

  // 数据源切换（命令 / 设置项双向）：auto | cli | builtin
  context.subscriptions.push(
    vscode.commands.registerCommand('wot-ui-intellisense.switchDataSource', async () => {
      const current = readDataSourceMode();
      const picked = await vscode.window.showQuickPick(
        [
          {
            label: '自动（推荐）',
            description: current === 'auto' ? '当前' : '',
            detail: '启动先用内置数据；检测到 Open Wot CLI 时询问并改用其数据（不阻塞启动）',
            value: 'auto' as DataSourceMode,
          },
          {
            label: '使用 Open Wot CLI 数据',
            description: current === 'cli' ? '当前' : '',
            detail: '直接读取本地已安装的 @wot-ui/cli 数据（与项目 wot-ui 版本一致）',
            value: 'cli' as DataSourceMode,
          },
          {
            label: '仅使用内置数据',
            description: current === 'builtin' ? '当前' : '',
            detail: '完全离线，不读取 CLI / open-wot 数据',
            value: 'builtin' as DataSourceMode,
          },
        ],
        { placeHolder: `当前数据源：${dataSourceModeLabel(current)}` }
      );
      if (!picked) {
        return;
      }
      if (picked.value === current) {
        vscode.window.showInformationMessage(`数据源已是「${dataSourceModeLabel(current)}」`);
        return;
      }
      if (picked.value === 'cli') {
        const root = workspaceRoot();
        const installed = root
          ? ((await getCliVersion(root)) ?? findInstalledCliVersion())
          : null;
        if (!installed) {
          const choice = await vscode.window.showInformationMessage(
            '未检测到 Open Wot CLI，暂时无法使用 CLI 数据源。是否复制安装命令？',
            '复制安装命令',
            '取消'
          );
          if (choice === '复制安装命令') {
            await vscode.env.clipboard.writeText('npm install -g @wot-ui/cli@latest');
            vscode.window.showInformationMessage('已复制：npm install -g @wot-ui/cli@latest');
          }
          return;
        }
        const activeFamily = state.getActiveVersion();
        if (
          activeFamily === 'vx' &&
          root &&
          !(await supportsLibraryOption(root, { cliVersion: installed ?? undefined }))
        ) {
          // 旧版 CLI 无 X 数据，切换也无意义，直接提示升级
          await maybeWarnCliDataUnavailable('vx', installed);
          return;
        }
        await context.workspaceState.update(DATA_SOURCE_CONSENT_KEY, 'granted');
      }
      suppressModeReload = true;
      try {
        await vscode.workspace
          .getConfiguration(CONFIG_SECTION)
          .update('dataSource.mode', picked.value, vscode.ConfigurationTarget.Workspace);
      } finally {
        suppressModeReload = false;
      }
      await reloadDataSource();
      const snap = state.getVersionSnapshot();
      vscode.window.showInformationMessage(
        `数据源已切换为「${dataSourceModeLabel(picked.value)}」${snap ? `（${describeSource(snap)}）` : ''}`
      );
    })
  );

  // 重置缓存与提示状态：清掉授权/已提醒记录 + 组件缓存，并重新检测数据源
  context.subscriptions.push(
    vscode.commands.registerCommand('wot-ui-intellisense.resetState', async () => {
      const choice = await vscode.window.showWarningMessage(
        '将重置以下内容并重建组件缓存：\n' +
          '• 数据源授权与“已提醒”记录（更新 / 安装建议 / 不支持 X）\n' +
          '• v1 / v2 / vx 组件缓存\n\n' +
          '重置后会重新检测数据源，可能会重新弹出授权或升级提示。',
        { modal: true },
        '重置并重建'
      );
      if (choice !== '重置并重建') {
        return;
      }
      await resetCliState(context.globalState, context.workspaceState);
      clearLibrarySupportCache();
      cliDatasets.clear();
      clearComponentCaches(cacheManager);
      cssVarProvider?.invalidate();
      await sync(true);
      void setupCliDataSource().catch((error) =>
        console.error('[wot-ui-intellisense] 重置后重建数据源失败:', error)
      );
      vscode.window.showInformationMessage('Wot UI: 已重置缓存与提示记录，正在重新检测数据源');
    })
  );

  // 配置变化
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(`${CONFIG_SECTION}.enable`)) {
        state.setEnabled(readEnabled());
      }
      if (event.affectsConfiguration(`${CONFIG_SECTION}.dataSource.mode`) && !suppressModeReload) {
        // 从设置界面修改数据源：稍后重建，避免与命令内的重建互相竞争
        setTimeout(() => {
          void reloadDataSource().catch((error) =>
            console.error('[wot-ui-intellisense] 切换数据源失败:', error)
          );
        }, 150);
      }
    })
  );

  // package.json / 工作区变化时重新检测（依赖安装、切换项目、版本变化）
  let resyncTimer: NodeJS.Timeout | undefined;
  const scheduleResync = () => {
    if (resyncTimer) { clearTimeout(resyncTimer); }
    resyncTimer = setTimeout(() => {
      versionDetector.clearResolutionCache();
      void sync(false, false).then(() =>
        applyVersionForDocument(vscode.window.activeTextEditor?.document)
      );
    }, RESYNC_DEBOUNCE_MS);
  };

  const packageWatcher = vscode.workspace.createFileSystemWatcher(PACKAGE_JSON_GLOB);
  packageWatcher.onDidChange(scheduleResync);
  packageWatcher.onDidCreate(scheduleResync);
  packageWatcher.onDidDelete(scheduleResync);
  context.subscriptions.push(packageWatcher);
  context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(scheduleResync));

  // 先注册 Provider（检测期间可显示“检测中”占位），再同步版本与缓存
  try {
    const providers = await registerAll(context);
    cssVarProvider = providers?.cssVarProvider;
    console.log('✅ registerAll 执行成功');
  } catch (error) {
    console.error('❌ registerAll 执行失败:', error);
  }

  // 启动策略：先用内置/磁盘数据就绪（快），再在后台检测 CLI 并按需重建（不阻塞启动）。
  await sync();

  // 已安装 @wot-ui/cli 时，静默检查是否有新版本并提醒（不阻塞激活、失败静默）
  void checkCliUpdate(context).catch((error) => {
    console.error('[wot-ui-intellisense] 检查 CLI 更新失败:', error);
  });

  // 后台询问/启用 CLI 数据源（失败静默、不阻塞）
  void setupCliDataSource().catch((error) => {
    console.error('[wot-ui-intellisense] 启用 CLI 数据源失败:', error);
  });

  // 按当前活动文件解析版本（monorepo 支持）：切换 / 打开文件时，用该文件所属子包的版本
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      void applyVersionForDocument(editor?.document);
    }),
    vscode.workspace.onDidOpenTextDocument((document) => {
      if (document === vscode.window.activeTextEditor?.document) {
        void applyVersionForDocument(document);
      }
    })
  );
  await applyVersionForDocument(vscode.window.activeTextEditor?.document);

  // 属性值诊断（默认开启）：校验 wd-* 组件静态属性值是否在文档可选值范围内
  const diagnostics = new WotUIDiagnosticProvider(context);
  diagnosticsRef = diagnostics;
  context.subscriptions.push(diagnostics);
  diagnostics.register(context);
  diagnostics.validateAllOpen();

  console.log('✅ Wot UI IntelliSense 插件注册完成!');
}

export function deactivate() {
  console.log('🚫 Wot UI IntelliSense 插件已停用!');
}
