import * as vscode from 'vscode';
import type { ComponentData } from '../types/component';
import { ComponentCacheManager } from '../services/cache/cache-manager';
import { ExtensionState } from '../services/state';
import {
  buildCssVarIndex,
  buildThemeVarIndex,
  lookupCssVar,
  suggestCssVars,
  suggestThemeVars,
  type CssVarEntry,
} from '../services/css-var-index';
import { resolveDocumentFamily } from '../utils/resolve-doc-version';

const CSS_VAR_RE = /--[\w-]+/;
const CSS_VAR_PREFIX_RE = /--[\w-]*$/;
const THEME_WORD_RE = /[A-Za-z0-9_$]+/;
const THEME_IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * CSS 变量能力（数据来自 open-wot 的 cssVars 字段）：
 * - v2（`--wot-*`）：在 `--wot-` 上显示默认值/说明/所属组件，输入前缀时补全；
 * - X（`:theme-vars="{ buttonDangerBg: ... }"`）：在对象内补全/悬浮**驼峰**主题变量名。
 * 按文件解析组件线（monorepo 友好）；当前版本无数据时自然为空，不影响其它功能。
 */
export class CssVarProvider implements vscode.HoverProvider, vscode.CompletionItemProvider {
  private readonly indexCache = new Map<string, Map<string, CssVarEntry[]>>();
  private readonly themeIndexCache = new Map<string, Map<string, CssVarEntry[]>>();

  constructor(private readonly cacheManager: ComponentCacheManager) {}

  /** 数据重建后调用，清空索引缓存。 */
  invalidate(): void {
    this.indexCache.clear();
    this.themeIndexCache.clear();
  }

  private loadComponents(version: string): ComponentData[] {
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
    return components;
  }

  private getIndex(version: string): Map<string, CssVarEntry[]> {
    const cached = this.indexCache.get(version);
    if (cached) {
      return cached;
    }
    const index = buildCssVarIndex(this.loadComponents(version));
    this.indexCache.set(version, index);
    return index;
  }

  private getThemeIndex(version: string): Map<string, CssVarEntry[]> {
    const cached = this.themeIndexCache.get(version);
    if (cached) {
      return cached;
    }
    const index = buildThemeVarIndex(this.loadComponents(version));
    this.themeIndexCache.set(version, index);
    return index;
  }

  /** 光标是否位于 `theme-vars` / `themeVars` 的对象字面量内。 */
  private isInsideThemeVars(document: vscode.TextDocument, position: vscode.Position): boolean {
    const before = document.getText(new vscode.Range(new vscode.Position(0, 0), position));
    const idx = Math.max(before.lastIndexOf('theme-vars'), before.lastIndexOf('themeVars'));
    if (idx === -1) {
      return false;
    }
    let depth = 0;
    for (let i = idx; i < before.length; i++) {
      const ch = before[i];
      if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
      }
    }
    return depth > 0;
  }

  private currentWordPrefix(document: vscode.TextDocument, position: vscode.Position): string {
    const lineText = document.lineAt(position.line).text.substring(0, position.character);
    const match = lineText.match(/[A-Za-z0-9_$]*$/);
    return match ? match[0] : '';
  }

  /**
   * 是否处于 `theme-vars` 对象的「键名」位置（而非值位置）。
   * 用于避免在输入颜色/数值等值时也弹出主题变量补全。
   */
  private isAtThemeVarKeyPosition(
    document: vscode.TextDocument,
    position: vscode.Position
  ): boolean {
    if (!this.isInsideThemeVars(document, position)) {
      return false;
    }
    const before = document.getText(new vscode.Range(new vscode.Position(0, 0), position));
    let segmentStart = 0;
    for (let i = before.length - 1; i >= 0; i--) {
      const ch = before[i];
      if (ch === '{' || ch === ',' || ch === '\n') {
        segmentStart = i + 1;
        break;
      }
    }
    // 当前键片段内若已出现 ':'，说明光标在值位置。
    return !before.slice(segmentStart).includes(':');
  }

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | null {
    const state = ExtensionState.getInstance();
    if (!state.isEnabled() || state.isDetecting()) {
      return null;
    }
    const version = resolveDocumentFamily(document);
    if (!version) {
      return null;
    }

    // X：优先处理 `:theme-vars` 内的驼峰主题变量
    if (version === 'vx') {
      const themeHover = this.provideThemeVarHover(document, position, version);
      if (themeHover) {
        return themeHover;
      }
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

  private provideThemeVarHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    version: string
  ): vscode.Hover | null {
    if (!this.isInsideThemeVars(document, position)) {
      return null;
    }
    const range = document.getWordRangeAtPosition(position, THEME_WORD_RE);
    if (!range) {
      return null;
    }
    const name = document.getText(range);
    if (!THEME_IDENT_RE.test(name)) {
      return null;
    }
    const entries = this.getThemeIndex(version).get(name);
    if (!entries || !entries.length) {
      return null;
    }

    const markdown = new vscode.MarkdownString();
    markdown.isTrusted = true;
    markdown.appendMarkdown(`**${name}**（X 主题变量）\n\n`);
    for (const entry of entries.slice(0, 3)) {
      const meta: string[] = [`组件 \`${entry.component}\``, `变量 \`${entry.cssName}\``];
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
    const version = resolveDocumentFamily(document);
    if (!version) {
      return [];
    }

    // X：`:theme-vars` 对象内补全驼峰主题变量名（仅在键名位置，值位置不打扰）
    if (version === 'vx' && this.isAtThemeVarKeyPosition(document, position)) {
      const prefix = this.currentWordPrefix(document, position);
      return suggestThemeVars(this.getThemeIndex(version), prefix).map(({ name, entry }) => {
        const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Property);
        item.detail = entry.defaultValue
          ? `${entry.component} · ${entry.defaultValue}`
          : entry.component;
        const doc = new vscode.MarkdownString(entry.description || '');
        doc.appendMarkdown(`\n\n变量：\`${entry.cssName}\``);
        item.documentation = doc;
        item.insertText = new vscode.SnippetString(`${name}: $1`);
        return item;
      });
    }

    // 其它情况：`--wot-` 前缀补全（v2 与 X 自定义 CSS 变量通用）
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
