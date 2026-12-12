import * as vscode from 'vscode';
import type { ComponentData } from '../types/component';
import { ComponentCacheManager } from '../services/cache/cache-manager';
import { ExtensionState } from '../services/state';
import {
  buildCssVarIndex,
  lookupCssVar,
  suggestCssVars,
  type CssVarEntry,
} from '../services/css-var-index';

const CSS_VAR_RE = /--[\w-]+/;
const CSS_VAR_PREFIX_RE = /--[\w-]*$/;

/**
 * CSS 变量能力（数据来自 open-wot 的 cssVars 字段）：
 * - hover：在 `--wot-*` 上显示默认值/说明/所属组件
 * - 补全：输入 `--wot-` 前缀时列出候选
 * 无 open-wot 数据（或当前版本数据缺 cssVars）时自然为空，不影响其它功能。
 */
export class CssVarProvider implements vscode.HoverProvider, vscode.CompletionItemProvider {
  private readonly indexCache = new Map<string, Map<string, CssVarEntry[]>>();

  constructor(private readonly cacheManager: ComponentCacheManager) {}

  /** 数据重建后调用，清空索引缓存。 */
  invalidate(): void {
    this.indexCache.clear();
  }

  private getIndex(version: string): Map<string, CssVarEntry[]> {
    const cached = this.indexCache.get(version);
    if (cached) {
      return cached;
    }
    const components: ComponentData[] = [];
    for (const name of this.cacheManager.getCachedComponents(version)) {
      if (name.startsWith('use-')) {
        continue;
      }
      const data = this.cacheManager.getComponentData(version, name);
      if (data) {
        components.push(data);
      }
    }
    const index = buildCssVarIndex(components);
    this.indexCache.set(version, index);
    return index;
  }

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | null {
    const state = ExtensionState.getInstance();
    if (!state.isEnabled() || state.isDetecting()) {
      return null;
    }
    const version = state.getActiveVersion();
    if (!version) {
      return null;
    }
    const range = document.getWordRangeAtPosition(position, CSS_VAR_RE);
    if (!range) {
      return null;
    }
    const name = document.getText(range);
    if (!name.startsWith('--wot-')) {
      return null;
    }
    const entries = lookupCssVar(this.getIndex(version), name);
    if (!entries.length) {
      return null;
    }

    const markdown = new vscode.MarkdownString();
    markdown.isTrusted = true;
    markdown.appendMarkdown(`**${name}**\n\n`);
    for (const entry of entries.slice(0, 3)) {
      const meta: string[] = [`组件 \`${entry.component}\``];
      if (entry.defaultValue) {
        meta.push(`默认值 \`${entry.defaultValue}\``);
      }
      markdown.appendMarkdown(`${meta.join(' · ')}\n\n`);
      if (entry.description) {
        markdown.appendMarkdown(`${entry.description}\n\n`);
      }
    }
    return new vscode.Hover(markdown, range);
  }

  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.CompletionItem[] {
    const state = ExtensionState.getInstance();
    if (!state.isEnabled() || state.isDetecting()) {
      return [];
    }
    const version = state.getActiveVersion();
    if (!version) {
      return [];
    }
    const linePrefix = document.lineAt(position).text.substring(0, position.character);
    const match = linePrefix.match(CSS_VAR_PREFIX_RE);
    if (!match) {
      return [];
    }
    const prefix = match[0];
    return suggestCssVars(this.getIndex(version), prefix).map(({ name, entry }) => {
      const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Variable);
      item.detail = entry.defaultValue
        ? `${entry.component} · ${entry.defaultValue}`
        : entry.component;
      item.documentation = new vscode.MarkdownString(entry.description || '');
      return item;
    });
  }
}
