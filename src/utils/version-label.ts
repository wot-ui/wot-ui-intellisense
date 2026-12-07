/**
 * 统一的版本展示名：
 *   v1 -> v1，v2 -> v2，vx -> X（X 大写）
 * 用于状态栏、hover 标题、补全描述，保证叫法一致。
 */
export function displayVersion(version: string): string {
  const normalized = version.toLowerCase();
  return normalized === 'vx' ? 'X' : normalized;
}
