import * as vscode from 'vscode';
import { ComponentCacheManager } from '../services/cache/cache-manager';
import { ExtensionState } from '../services/state';
import { camelToKebab } from '../utils/new_index';
import { closestMatch } from '../utils/did-you-mean';
import { resolveDocumentFamily } from '../utils/resolve-doc-version';

const DIAG_SOURCE = 'Wot UI IntelliSense';
const CONFIG_SECTION = 'wot-ui-intellisense';
const DEBOUNCE_MS = 300;
const COMPONENT_LANGUAGES = new Set(['vue', 'html', 'uvue']);

const GLOBAL_ATTRIBUTES = new Set([
  'class', 'style', 'id', 'key', 'ref', 'slot', 'is', 'part', 'role', 'tabindex',
  'title', 'lang', 'dir', 'hidden', 'draggable', 'contenteditable',
  // uni-app / 小程序常用全局属性，避免被误报为未知属性
  'hover-class', 'hover-start-time', 'hover-stay-time', 'hover-stop-propagation',
  'hover-image-scale', 'hover-scale', 'show-menu-by-longpress',
]);

function isGlobalAttribute(name: string): boolean {
  const lower = name.toLowerCase();
  if (GLOBAL_ATTRIBUTES.has(lower)) {
    return true;
  }
  return lower.startsWith('data-') || lower.startsWith('aria-');
}

/**
 * 属性值诊断：校验 wd-* 组件标签上「静态字面量」属性值是否在文档声明的可选值范围内。
 * 对应 README 宣称的「属性值验证 / 错误诊断」。只校验字面量，不触碰 `:prop` / `@event` 等表达式绑定，
 * 以避免误报。
 */
export class WotUIDiagnosticProvider implements vscode.Disposable {
  private collection?: vscode.DiagnosticCollection;
  private readonly cacheManager: ComponentCacheManager;
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(context: vscode.ExtensionContext) {
    this.cacheManager = ComponentCacheManager.getInstance(context);
  }

  /** 注册诊断集合与文档监听（扩展激活时调用一次）。 */
  register(context: vscode.ExtensionContext): void {
    this.collection = vscode.languages.createDiagnosticCollection('wot-ui-intellisense');
    context.subscriptions.push(this.collection);
    context.subscriptions.push(
      vscode.workspace.onDidOpenTextDocument((doc) => this.validate(doc)),
      vscode.workspace.onDidChangeTextDocument((event) => this.schedule(event.document)),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        const timer = this.timers.get(this.docKey(doc));
        if (timer) {
          clearTimeout(timer);
          this.timers.delete(this.docKey(doc));
        }
        this.collection?.delete(doc.uri);
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration(`${CONFIG_SECTION}.diagnostics.enable`) ||
          event.affectsConfiguration(`${CONFIG_SECTION}.diagnostics.unknownAttributes`) ||
          event.affectsConfiguration(`${CONFIG_SECTION}.diagnostics.unknownComponents`) ||
          event.affectsConfiguration(`${CONFIG_SECTION}.enable`)
        ) {
          this.validateAllOpen();
        }
      })
    );
  }

  /** 校验当前已打开的所有文档（版本就绪 / 配置变化后补跑一次）。 */
  validateAllOpen(): void {
    for (const doc of vscode.workspace.textDocuments ?? []) {
      this.validate(doc);
    }
  }

  /** 计算诊断（纯逻辑，便于单测）。 */
  computeDiagnostics(document: vscode.TextDocument): vscode.Diagnostic[] {
    const state = ExtensionState.getInstance();
    if (!state.isEnabled() || state.isDetecting()) {
      return [];
    }
    if (!COMPONENT_LANGUAGES.has(document.languageId)) {
      return [];
    }
    if (!this.isDiagnosticsEnabled()) {
      return [];
    }
    const version = resolveDocumentFamily(document);
    if (!version) {
      return [];
    }
    // 该组件线缓存尚未就绪（monorepo 下非当前文件常见）：跳过，避免误判为「未知组件」。
    if (this.cacheManager.getCachedComponents(version).length === 0) {
      return [];
    }

    const diagnostics: vscode.Diagnostic[] = [];
    const text = document.getText();
    const tagRe = /<([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
    let tagMatch: RegExpExecArray | null;

    while ((tagMatch = tagRe.exec(text)) !== null) {
      const tagName = tagMatch[1];
      if (!tagName.startsWith('wd-')) {
        continue;
      }
      const componentName = tagName.replace(/^wd-/, '');
      const componentData = this.cacheManager.getComponentData(version, componentName);

      if (!componentData) {
        if (this.isUnknownComponentsEnabled()) {
          const start = document.positionAt(tagMatch.index + 1);
          const end = document.positionAt(tagMatch.index + 1 + tagName.length);
          const diagnostic = new vscode.Diagnostic(
            new vscode.Range(start, end),
            `未知组件 "${tagName}"（当前 ${version} 数据中不存在）`,
            vscode.DiagnosticSeverity.Warning
          );
          diagnostic.source = DIAG_SOURCE;
          diagnostics.push(diagnostic);
        }
        continue;
      }

      const props = componentData.props ?? [];
      const knownNames = new Set<string>();
      for (const item of props) {
        knownNames.add(item.name);
        knownNames.add(camelToKebab(item.name));
      }
      for (const external of componentData.externalClasses ?? []) {
        knownNames.add(external.name);
        knownNames.add(camelToKebab(external.name));
      }
      const suggestionPool = [...knownNames];

      const attrText = tagMatch[2];
      const attrBaseOffset = tagMatch.index + 1 + tagName.length;
      const attrRe = /([@:]?[a-zA-Z0-9-_.]+)(?:\s*=\s*("([^"]*)"|'([^']*)'))?/g;
      let attrMatch: RegExpExecArray | null;

      while ((attrMatch = attrRe.exec(attrText)) !== null) {
        const rawName = attrMatch[1];
        // 跳过事件与动态绑定，只校验普通属性
        if (rawName.startsWith('@') || rawName.startsWith(':') || rawName.startsWith('v-')) {
          continue;
        }
        const value = attrMatch[3] ?? attrMatch[4];

        const prop = props.find(
          (item) => item.name === rawName || camelToKebab(item.name) === rawName
        );

        if (!prop) {
          const isKnown = knownNames.has(rawName);
          if (!isKnown && !isGlobalAttribute(rawName) && this.isUnknownAttributesEnabled()) {
            const suggestion = closestMatch(rawName, suggestionPool, 2);
            const nameRange = this.computeAttributeNameRange(document, attrMatch, attrBaseOffset, rawName);
            if (nameRange) {
              const message = suggestion
                ? `未知属性 "${rawName}"，是否想用 "${suggestion}"？`
                : `未知属性 "${rawName}"（${tagName} 无此属性）`;
              const diagnostic = new vscode.Diagnostic(
                nameRange,
                message,
                vscode.DiagnosticSeverity.Warning
              );
              diagnostic.source = DIAG_SOURCE;
              diagnostics.push(diagnostic);
            }
          }
          continue;
        }

        if (value === undefined) {
          continue;
        }

        const message = this.checkValue(prop, value);
        if (!message) {
          continue;
        }
        const valueRange = this.computeValueRange(document, attrMatch, attrBaseOffset, value);
        if (!valueRange) {
          continue;
        }

        const diagnostic = new vscode.Diagnostic(valueRange, message, vscode.DiagnosticSeverity.Warning);
        diagnostic.source = DIAG_SOURCE;
        diagnostics.push(diagnostic);
      }
    }

    return diagnostics;
  }

  /** 校验单个属性值，返回告警信息或 null。 */
  private checkValue(
    prop: { values?: string[]; type?: string },
    rawValue: string
  ): string | null {
    const value = rawValue.trim();
    if (!value) {
      return null;
    }
    // 只校验纯字面量：含空格 / 花括号 / 括号等视为表达式，跳过
    if (/[{}\s()[\]]/.test(value)) {
      return null;
    }

    if (prop.values?.length) {
      if (!prop.values.includes(value)) {
        return `属性值 “${value}” 不在可选值范围内：${prop.values.join(' / ')}`;
      }
      return null;
    }

    if (prop.type === 'boolean' && value !== 'true' && value !== 'false') {
      return `布尔属性只接受 true / false，当前为 “${value}”`;
    }

    return null;
  }

  /** 计算属性值在文档中的精确范围。 */
  private computeValueRange(
    document: vscode.TextDocument,
    attrMatch: RegExpExecArray,
    attrBaseOffset: number,
    value: string
  ): vscode.Range | null {
    if (!value) {
      return null;
    }
    const full = attrMatch[0];
    const eqIndex = full.indexOf('=');
    if (eqIndex === -1) {
      return null;
    }
    let quoteIndex = -1;
    for (let i = eqIndex + 1; i < full.length; i++) {
      if (full[i] === '"' || full[i] === "'") {
        quoteIndex = i;
        break;
      }
    }
    if (quoteIndex === -1) {
      return null;
    }
    const valueStart = attrBaseOffset + attrMatch.index + quoteIndex + 1;
    const start = document.positionAt(valueStart);
    const end = document.positionAt(valueStart + value.length);
    return new vscode.Range(start, end);
  }

  /** 计算属性名在文档中的精确范围（用于未知属性诊断）。 */
  private computeAttributeNameRange(
    document: vscode.TextDocument,
    attrMatch: RegExpExecArray,
    attrBaseOffset: number,
    rawName: string
  ): vscode.Range | null {
    const startOffset = attrBaseOffset + attrMatch.index;
    const start = document.positionAt(startOffset);
    const end = document.positionAt(startOffset + rawName.length);
    return new vscode.Range(start, end);
  }

  private isDiagnosticsEnabled(): boolean {
    const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
    return config.get<boolean>('diagnostics.enable', true) ?? true;
  }

  private isUnknownAttributesEnabled(): boolean {
    const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
    return config.get<boolean>('diagnostics.unknownAttributes', true) ?? true;
  }

  private isUnknownComponentsEnabled(): boolean {
    const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
    return config.get<boolean>('diagnostics.unknownComponents', true) ?? true;
  }

  /** 执行校验并写入诊断集合。 */
  validate(document: vscode.TextDocument): void {
    if (!this.collection) {
      return;
    }
    if (!COMPONENT_LANGUAGES.has(document.languageId)) {
      this.collection.delete(document.uri);
      return;
    }
    this.collection.set(document.uri, this.computeDiagnostics(document));
  }

  private schedule(document: vscode.TextDocument): void {
    const key = this.docKey(document);
    const existing = this.timers.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        this.validate(document);
      }, DEBOUNCE_MS)
    );
  }

  private docKey(document: vscode.TextDocument): string {
    const uri = (document as unknown as { uri?: { toString(): string } }).uri;
    return uri?.toString?.() ?? `doc:${(document as unknown as { fileName?: string }).fileName ?? ''}`;
  }

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.collection?.dispose();
  }
}
