import type { ComponentData } from '../types/component';

export interface CssVarEntry {
  component: string;
  name: string;
  defaultValue?: string;
  description: string;
  token?: string;
}

/** 汇总所有组件的 CSS 变量，按变量名建索引。 */
export function buildCssVarIndex(components: ComponentData[]): Map<string, CssVarEntry[]> {
  const index = new Map<string, CssVarEntry[]>();
  for (const component of components) {
    for (const cssVar of component.cssVars ?? []) {
      if (!cssVar?.name) {
        continue;
      }
      const entry: CssVarEntry = {
        component: component.name,
        name: cssVar.name,
        defaultValue: cssVar.defaultValue,
        description: cssVar.description ?? '',
        token: cssVar.token,
      };
      const list = index.get(cssVar.name);
      if (list) {
        list.push(entry);
      } else {
        index.set(cssVar.name, [entry]);
      }
    }
  }
  return index;
}

/** 按名称前缀列出唯一变量名（用于补全）。 */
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

export function lookupCssVar(
  index: Map<string, CssVarEntry[]>,
  name: string
): CssVarEntry[] {
  return index.get(name) ?? [];
}
