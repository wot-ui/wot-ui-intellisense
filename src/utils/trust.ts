import * as vscode from 'vscode';

/**
 * 工作区是否被信任。
 *
 * VS Code 在「受限模式（Untrusted Workspace）」下 `workspace.isTrusted === false`。
 * 此时**绝不能执行工作区里的可执行文件**（如 `node_modules/.bin/wot`），
 * 否则恶意仓库提交一个 `wot` 就能在用户授权前触发任意代码执行。
 *
 * 旧宿主 / 测试桩可能没有该字段（undefined），按「信任」处理以保持向后兼容。
 */
export function isWorkspaceTrusted(): boolean {
  const workspace = vscode.workspace as { isTrusted?: boolean };
  return workspace.isTrusted !== false;
}
