import type { ComponentData, CssVarData } from '../types/component';

export interface CssVarEntry {
  component: string;
  /** 真实 CSS 自定义属性名，如 `--wot-button-primary-bg`。 */
  cssName: string;
  /** 原始 name 字段（v2 为 `--wot-*`，vx 为驼峰 themeVar）。 */
  rawName: string;
  defaultValue?: string;
  description: string;
  token?: string;
}

function toKebab(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .toLowerCase();
}

function stripPrefix(value: string): string {
  return value.replace(/^--wot-/, '').replace(/^--/, '');
}

/**
 * 由原始 cssVar 计算真实 CSS 变量名，兼容两种 open-wot 数据形态：
 * - v2（wot-ui）：`name` 已是 `--wot-xxx`；
 * - vx（wot-ui-x）：`name` 为驼峰 themeVar，真正的变量名在 `token`（`--wot-<token>`）。
 */
export function resolveCssVarName(cssVar: CssVarData): string | null {
  const name = (cssVar.name || '').trim();
  if (name.startsWith('--')) {
    return name;
  }
  if (cssVar.token) {
    return `--wot-${stripPrefix(cssVar.token.trim())}`;
  }
  if (name) {
    return `--wot-${toKebab(name)}`;
  }
  return null;
}

/** 汇总所有组件的 CSS 变量，按真实变量名索引。 */
export function buildCssVarIndex(components: ComponentData[]): Map<string, CssVarEntry[]> {
  const index = new Map<string, CssVarEntry[]>();
  for (const component of components) {
    for (const cssVar of component.cssVars ?? []) {
      const cssName = resolveCssVarName(cssVar);
      if (!cssName) {
        continue;
      }
      const entry: CssVarEntry = {
        component: component.name,
        cssName,
        rawName: cssVar.name,
        defaultValue: cssVar.defaultValue,
        description: cssVar.description ?? '',
        token: cssVar.token,
      };
      const list = index.get(cssName);
      if (list) {
        list.push(entry);
      } else {
        index.set(cssName, [entry]);
      }
    }
  }
  return index;
}

/**
 * 汇总 X（uni-app x）的主题变量（`:theme-vars` 对象），按驼峰名索引。
 *
 * vx 的 cssVar 形如 `{ name: 'buttonDangerBg', token: 'button-danger-bg' }`，
 * 用户在 `:theme-vars="{ buttonDangerBg: '...' }"` 里写的是**驼峰名**，
 * 因此这类补全/悬浮要以 rawName（驼峰）为键，而不是归一化后的 `--wot-*`。
 * v2 的 cssVar 已是 `--wot-*`，不在本索引内。
 */
export function buildThemeVarIndex(components: ComponentData[]): Map<string, CssVarEntry[]> {
  const index = new Map<string, CssVarEntry[]>();
  for (const component of components) {
    for (const cssVar of component.cssVars ?? []) {
      const raw = (cssVar.name || '').trim();
      if (!raw || raw.startsWith('--')) {
        continue;
      }
      const cssName = resolveCssVarName(cssVar) ?? `--wot-${toKebab(raw)}`;
      const entry: CssVarEntry = {
        component: component.name,
        cssName,
        rawName: raw,
        defaultValue: cssVar.defaultValue,
        description: cssVar.description ?? '',
        token: cssVar.token,
      };
      const list = index.get(raw);
      if (list) {
        list.push(entry);
      } else {
        index.set(raw, [entry]);
      }
    }
  }
  return index;
}

/** 按名称前缀列出候选（用于补全）。 */
export function suggestCssVars(
  index: Map<string, CssVarEntry[]>,
  prefix: string,
  limit = 100
): Array<{ name: string; entry: CssVarEntry }> {
  const result: Array<{ name: string; entry: CssVarEntry }> = [];
  for (const [name, entries] of index) {
    if (name.startsWith(prefix) && entries.length > 0) {
      result.push({ name, entry: entries[0] });
    }
  }
  result.sort((a, b) => a.name.localeCompare(b.name));
  return result.slice(0, limit);
}

/** 按驼峰前缀列出主题变量候选（X `:theme-vars` 对象补全）。 */
export function suggestThemeVars(
  index: Map<string, CssVarEntry[]>,
  prefix: string,
  limit = 100
): Array<{ name: string; entry: CssVarEntry }> {
  const result: Array<{ name: string; entry: CssVarEntry }> = [];
  for (const [name, entries] of index) {
    if (name.toLowerCase().startsWith(prefix.toLowerCase()) && entries.length > 0) {
      result.push({ name, entry: entries[0] });
    }
  }
  result.sort((a, b) => a.name.localeCompare(b.name));
  return result.slice(0, limit);
}

export function lookupCssVar(
  index: Map<string, CssVarEntry[]>,
  name: string
): CssVarEntry[] {
  return index.get(name) ?? [];
}
