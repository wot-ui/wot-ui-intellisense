import type { CssVarData, EventData, PropData, SlotData } from '../types/component';
import { resolveCssVarName } from './css-var-index';

/** 单个版本快照中一个组件用到的可比对数据。 */
export interface SnapshotComponent {
  tag: string;
  props: PropData[];
  events: EventData[];
  slots: SlotData[];
  cssVars: CssVarData[];
}

export type VersionDataset = Map<string, SnapshotComponent>;

export interface FieldChange {
  name: string;
  kind: 'added' | 'removed' | 'changed';
  detail?: string;
}

export interface ComponentDiff {
  tag: string;
  status: 'added' | 'removed' | 'changed';
  props: FieldChange[];
  events: FieldChange[];
  slots: FieldChange[];
  cssVars: FieldChange[];
}

export interface VersionDiff {
  from: string;
  to: string;
  components: ComponentDiff[];
  summary: {
    addedComponents: number;
    removedComponents: number;
    changedComponents: number;
  };
}

interface Named {
  name: string;
}

function diffNamed<T extends Named>(
  from: T[],
  to: T[],
  compare: (a: T, b: T) => string | null
): FieldChange[] {
  const changes: FieldChange[] = [];
  const fromMap = new Map(from.map((item) => [item.name, item]));
  const toMap = new Map(to.map((item) => [item.name, item]));
  for (const [name, a] of fromMap) {
    const b = toMap.get(name);
    if (!b) {
      changes.push({ name, kind: 'removed' });
      continue;
    }
    const detail = compare(a, b);
    if (detail) {
      changes.push({ name, kind: 'changed', detail });
    }
  }
  for (const name of toMap.keys()) {
    if (!fromMap.has(name)) {
      changes.push({ name, kind: 'added' });
    }
  }
  return changes;
}

function diffProp(a: PropData, b: PropData): string | null {
  const parts: string[] = [];
  if ((a.type || '') !== (b.type || '')) {
    parts.push(`类型 ${a.type || '-'} → ${b.type || '-'}`);
  }
  const fromValues = (a.values || []).join(' / ');
  const toValues = (b.values || []).join(' / ');
  if (fromValues !== toValues) {
    parts.push(`可选值 [${fromValues}] → [${toValues}]`);
  }
  if ((a.default || '') !== (b.default || '')) {
    parts.push(`默认值 ${a.default || '-'} → ${b.default || '-'}`);
  }
  return parts.length ? parts.join('；') : null;
}

function diffEvent(a: EventData, b: EventData): string | null {
  const parts: string[] = [];
  if ((a.parameters || '') !== (b.parameters || '')) {
    parts.push(`参数 ${a.parameters || '-'} → ${b.parameters || '-'}`);
  }
  return parts.length ? parts.join('；') : null;
}

function diffSlot(a: SlotData, b: SlotData): string | null {
  if ((a.description || '') !== (b.description || '')) {
    return `说明已变更`;
  }
  return null;
}

interface CssVarItem {
  name: string;
  defaultValue?: string;
  description: string;
}

function toCssVarItems(list: CssVarData[]): CssVarItem[] {
  const items: CssVarItem[] = [];
  for (const cssVar of list) {
    const name = resolveCssVarName(cssVar);
    if (name) {
      items.push({ name, defaultValue: cssVar.defaultValue, description: cssVar.description ?? '' });
    }
  }
  return items;
}

function diffCssVar(a: CssVarItem, b: CssVarItem): string | null {
  const parts: string[] = [];
  if ((a.defaultValue || '') !== (b.defaultValue || '')) {
    parts.push(`默认值 ${a.defaultValue || '-'} → ${b.defaultValue || '-'}`);
  }
  return parts.length ? parts.join('；') : null;
}

/** 比较两个版本快照，输出按组件的字段级差异。 */
export function diffDatasets(
  from: VersionDataset,
  to: VersionDataset,
  fromLabel: string,
  toLabel: string
): VersionDiff {
  const components: ComponentDiff[] = [];
  const tags = new Set<string>([...from.keys(), ...to.keys()]);
  for (const tag of tags) {
    const a = from.get(tag);
    const b = to.get(tag);
    if (a && !b) {
      components.push({ tag, status: 'removed', props: [], events: [], slots: [], cssVars: [] });
      continue;
    }
    if (!a && b) {
      components.push({ tag, status: 'added', props: [], events: [], slots: [], cssVars: [] });
      continue;
    }
    if (!a || !b) {
      continue;
    }
    const props = diffNamed(a.props, b.props, diffProp);
    const events = diffNamed(a.events, b.events, diffEvent);
    const slots = diffNamed(a.slots, b.slots, diffSlot);
    const cssVars = diffNamed(toCssVarItems(a.cssVars), toCssVarItems(b.cssVars), diffCssVar);
    if (props.length || events.length || slots.length || cssVars.length) {
      components.push({ tag, status: 'changed', props, events, slots, cssVars });
    }
  }
  components.sort((x, y) => x.tag.localeCompare(y.tag));
  return {
    from: fromLabel,
    to: toLabel,
    components,
    summary: {
      addedComponents: components.filter((c) => c.status === 'added').length,
      removedComponents: components.filter((c) => c.status === 'removed').length,
      changedComponents: components.filter((c) => c.status === 'changed').length,
    },
  };
}

const MARK: Record<FieldChange['kind'], string> = {
  added: '➕',
  removed: '➖',
  changed: '✏️',
};

function renderSection(title: string, changes: FieldChange[]): string[] {
  if (!changes.length) {
    return [];
  }
  const lines = [`### ${title}`];
  for (const change of changes) {
    const detail = change.detail ? `：${change.detail}` : '';
    lines.push(`- ${MARK[change.kind]} \`${change.name}\`${detail}`);
  }
  lines.push('');
  return lines;
}

/** 生成 Markdown 形式的差异报告。 */
export function formatDiffReport(diff: VersionDiff): string {
  const lines: string[] = [];
  lines.push(`# Wot UI 版本差异：${diff.from} → ${diff.to}`);
  lines.push('');
  lines.push(
    `> 汇总：新增组件 **${diff.summary.addedComponents}**，移除组件 **${diff.summary.removedComponents}**，变更组件 **${diff.summary.changedComponents}**`
  );
  lines.push('');
  if (!diff.components.length) {
    lines.push('两个版本之间没有检测到差异。');
    return lines.join('\n');
  }
  for (const component of diff.components) {
    if (component.status === 'added') {
      lines.push(`## \`${component.tag}\` 💚 新增组件`);
      lines.push('');
      continue;
    }
    if (component.status === 'removed') {
      lines.push(`## \`${component.tag}\` 🗑 移除组件`);
      lines.push('');
      continue;
    }
    lines.push(`## \`${component.tag}\``);
    lines.push('');
    lines.push(...renderSection('属性', component.props));
    lines.push(...renderSection('事件', component.events));
    lines.push(...renderSection('插槽', component.slots));
    lines.push(...renderSection('CSS 变量', component.cssVars));
  }
  return lines.join('\n').trimEnd();
}
