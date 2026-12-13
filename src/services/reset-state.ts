/**
 * 「重置缓存与提示状态」共用的清理逻辑。
 * 只依赖最小接口（可注入），便于单测，也方便以后增减需要清理的状态键。
 */

/** 最小的 Memento 写入接口（vscode.Memento 结构兼容）。 */
export interface StateWriter {
  update(key: string, value: unknown): unknown;
}

/** 最小的组件缓存清理接口（ComponentCacheManager 结构兼容）。 */
export interface VersionCacheClearer {
  clearVersionCache(version: string): void;
}

/** 全局状态键：更新检查（已提醒的版本 / 检查时间）。 */
export const RESET_GLOBAL_KEYS = ['wotUiCli.updateCheck'] as const;

/** 工作区状态键：安装建议、数据源授权、数据不可用提示。 */
export const RESET_WORKSPACE_KEYS = [
  'wotUiCli.installSuggestionShown',
  'wotUiCli.dataSourceConsent',
  'wotUiCli.dataUnavailableNotice',
  'wotUiCli.loadFailedNotice',
] as const;

/** 清空所有与 CLI 数据源/提示相关的状态键（下次激活会重新检测与提示）。 */
export async function resetCliState(
  globalState: StateWriter,
  workspaceState: StateWriter
): Promise<void> {
  for (const key of RESET_GLOBAL_KEYS) {
    await globalState.update(key, undefined);
  }
  for (const key of RESET_WORKSPACE_KEYS) {
    await workspaceState.update(key, undefined);
  }
}

/** 清空 v1 / v2 / vx 三个组件线的缓存（内存 + 磁盘）。 */
export function clearComponentCaches(cacheManager: VersionCacheClearer): void {
  for (const version of ['v1', 'v2', 'vx']) {
    cacheManager.clearVersionCache(version);
  }
}
