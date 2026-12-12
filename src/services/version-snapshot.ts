import { isNewerVersion } from './update-check';
import { displayVersion } from '../utils/version-label';

export type VersionFamily = 'v1' | 'v2' | 'vx';

/**
 * 一次解析后的「三方版本」快照，用于在状态栏 / 版本信息弹窗中展示，
 * 帮助用户判断「项目 wot-ui 版本 × 文档数据版本 × 插件内置版本」是否一致。
 */
export interface VersionSnapshot {
  family: VersionFamily;
  /** 项目实际解析到的 wot-ui 版本（可能是 latest 或范围清洗后的值）。 */
  projectVersion: string;
  /** 当前文档数据来源。 */
  source: 'builtin' | 'openwot' | 'cli';
  /** 实际使用的数据版本。 */
  dataVersion: string;
  /** 插件内置文档版本（同 family 的常量）。 */
  builtinVersion: string;
}

function normalizeSemver(value: string | undefined | null): string | null {
  if (!value) {
    return null;
  }
  const match = String(value)
    .trim()
    .replace(/^[\^~>=<\s]+/, '')
    .match(/^(\d+)\.(\d+)\.(\d+)/);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : null;
}

/** 数据来源单行描述，如 `open-wot 2.5.1（内置 2.5.1）` 或 `内置 2.4.0`。 */
export function describeSource(snapshot: VersionSnapshot): string {
  if (snapshot.source === 'cli') {
    return `Open Wot CLI ${snapshot.dataVersion}（内置 ${snapshot.builtinVersion}）`;
  }
  if (snapshot.source === 'openwot') {
    return `open-wot ${snapshot.dataVersion}（内置 ${snapshot.builtinVersion}）`;
  }
  return `内置 ${snapshot.builtinVersion}`;
}

/** 检测版本漂移，返回告警文案；一致或无法判断时返回 null。 */
export function detectDrift(snapshot: VersionSnapshot): string | null {
  const project = normalizeSemver(snapshot.projectVersion);
  const data = normalizeSemver(snapshot.dataVersion);
  if (!project || !data || project === data) {
    return null;
  }
  if (isNewerVersion(project, data)) {
    return `数据版本落后于项目：项目 ${project} > 数据 ${data}，部分新属性可能缺失，建议升级 Open Wot / 刷新数据`;
  }
  return `数据版本比项目新：数据 ${data} > 项目 ${project}，可能包含项目尚未支持的属性`;
}

/** 生成人类可读的三方版本快照（用于「版本信息」弹窗）。 */
export function formatSnapshot(snapshot: VersionSnapshot): string {
  const lines = [
    `组件线：${displayVersion(snapshot.family)}`,
    `项目 wot-ui 版本：${snapshot.projectVersion || '未知'}`,
    `文档数据来源：${describeSource(snapshot)}`,
    `内置文档版本：${snapshot.builtinVersion}`,
  ];
  const drift = detectDrift(snapshot);
  if (drift) {
    lines.push('', `⚠ ${drift}`);
  }
  return lines.join('\n');
}
