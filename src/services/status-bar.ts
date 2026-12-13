import * as vscode from 'vscode';

import { displayVersion } from '../utils/version-label';

const REFRESH_COMMAND = 'wot-ui-intellisense.refreshComponents';

/**
 * 状态栏提示：检测中 / 初始化进度 / 就绪 / 未识别。
 */
export class WotUIStatusBar {
  private item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    this.item.command = REFRESH_COMMAND;
    this.item.show();
  }

  setDetecting(): void {
    this.item.text = '$(sync~spin) Wot UI 检测中…';
    this.item.tooltip = '正在检测 Wot UI 版本…';
    this.item.show();
  }

  setProgress(done: number, total: number): void {
    this.item.text = `$(sync~spin) Wot UI 初始化 ${done}/${total}`;
    this.item.tooltip = '正在解析组件文档并建立缓存…';
    this.item.show();
  }

  setReady(
    version: string,
    packageVersion?: string,
    source?: 'cli' | 'builtin',
    sourceDetail?: string
  ): void {
    const versionText = displayVersion(version);
    const suffix = packageVersion && packageVersion !== 'latest' ? ` ${packageVersion}` : '';
    const sourceTag = source ? ` · ${source === 'cli' ? 'CLI' : '内置'}` : '';
    this.item.text = `$(check) Wot UI ${versionText}${suffix}${sourceTag}`;
    const detail = sourceDetail ? `\n数据：${sourceDetail}` : '';
    this.item.tooltip = `Wot UI IntelliSense 就绪（${versionText}${suffix}${sourceTag}）${detail}\n点击刷新组件缓存`;
    this.item.show();
  }

  setFallback(version: string): void {
    const versionText = displayVersion(version);
    this.item.text = `$(warning) Wot UI ${versionText} · 内置（未识别依赖）`;
    this.item.tooltip = `未在当前工作区识别到 Wot UI 依赖，暂用 ${versionText} 内置文档；打开正确项目或点击重试`;
    this.item.show();
  }

  setError(message?: string): void {
    this.item.text = '$(warning) Wot UI 初始化失败';
    this.item.tooltip = message || '点击重试';
    this.item.show();
  }

  setUnknown(): void {
    // 非 Wot UI 项目时静默隐藏，避免打扰
    this.item.hide();
  }

  dispose(): void {
    this.item.dispose();
  }
}
