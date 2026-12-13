import * as vscode from 'vscode';
import { WotUIVersionDetector } from '../services/detector/version-detector';
import { ExtensionState } from '../services/state';

export type ComponentFamily = 'v1' | 'v2' | 'vx';

/**
 * 解析某个文档所属的组件线（v1 / v2 / vx）。
 *
 * monorepo 中不同子包可能使用不同组件线，必须**按文件**解析，而不是全局 activeVersion，
 * 否则非当前文件的诊断 / CSS 变量会按错误的组件线校验。
 * 解析不到时回退到当前活动版本。
 */
export function resolveDocumentFamily(document: vscode.TextDocument): ComponentFamily | null {
  const fsPath = (document as { uri?: { fsPath?: string } }).uri?.fsPath;
  if (fsPath) {
    const info = WotUIVersionDetector.getInstance().resolveVersionForPath(fsPath);
    if (info) {
      return info.version;
    }
  }
  return ExtensionState.getInstance().getActiveVersion();
}
