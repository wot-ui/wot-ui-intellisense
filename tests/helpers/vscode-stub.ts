// 轻量 vscode API stub：让依赖 `vscode` 的源码可以在纯 node 环境下被测试。
import * as fs from 'node:fs';
import * as path from 'node:path';

class Position {
  constructor(public line: number, public character: number) {}
}

class Range {
  constructor(public start: Position, public end: Position) {}
}

class MarkdownString {
  value: string;
  isTrusted = false;
  supportHtml = false;
  constructor(value = '') {
    this.value = value;
  }
  appendMarkdown(value: string): this {
    this.value += value;
    return this;
  }
  appendText(value: string): this {
    this.value += value;
    return this;
  }
  toString(): string {
    return this.value;
  }
}

class Hover {
  constructor(public contents: unknown, public range?: unknown) {}
}

class SnippetString {
  constructor(public value: string) {}
}

class CompletionItem {
  label: unknown;
  kind?: unknown;
  detail?: string;
  documentation?: unknown;
  insertText?: unknown;
  sortText?: string;
  preselect?: boolean;
  command?: unknown;
  constructor(label: unknown, kind?: unknown) {
    this.label = label;
    this.kind = kind;
  }
}

class Diagnostic {
  source?: string;
  constructor(
    public range: unknown,
    public message: string,
    public severity?: number
  ) {}
}

const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 };

const CompletionItemKind = {
  Text: 0,
  Method: 1,
  Function: 2,
  Constructor: 3,
  Field: 4,
  Variable: 5,
  Class: 6,
  Interface: 7,
  Module: 8,
  Property: 9,
  Unit: 10,
  Value: 11,
  Enum: 12,
  Keyword: 13,
  Snippet: 14,
  Color: 15,
  File: 16,
  Reference: 17,
  Folder: 18,
  EnumMember: 19,
  Constant: 20,
  Struct: 21,
  Event: 22,
  Operator: 23,
  TypeParameter: 24,
};

export const vscodeStub: any = {
  Position,
  Range,
  MarkdownString,
  Hover,
  SnippetString,
  CompletionItem,
  Diagnostic,
  DiagnosticSeverity,
  CompletionItemKind,
  Uri: {
    file: (fsPath: string) => ({ fsPath }),
  },
  workspace: {
    isTrusted: true,
    workspaceFolders: undefined as any,
    textDocuments: [] as any[],
    getConfiguration: () => ({ get: (_key?: string, defaultValue?: unknown) => defaultValue }),
    onDidOpenTextDocument: () => ({ dispose() {} }),
    onDidChangeTextDocument: () => ({ dispose() {} }),
    onDidCloseTextDocument: () => ({ dispose() {} }),
    onDidChangeConfiguration: () => ({ dispose() {} }),
  },
  window: {
    showInformationMessage: async () => undefined,
    showErrorMessage: async () => undefined,
  },
  commands: {
    registerCommand: () => ({ dispose() {} }),
    executeCommand: async () => undefined,
  },
  languages: {
    registerCompletionItemProvider: () => ({ dispose() {} }),
    registerHoverProvider: () => ({ dispose() {} }),
    createDiagnosticCollection: () => ({
      set: () => undefined,
      delete: () => undefined,
      clear: () => undefined,
      dispose: () => undefined,
    }),
  },
};

let installed = false;

/**
 * 在 require 任何依赖 vscode 的源码之前调用一次。
 * 做法：在编译产物目录（out-tests/node_modules/vscode）落一个真实桩包，
 * 让 Node 的模块解析直接命中，避免依赖 Node 内部私有的 Module._load。
 */
export function installVscodeStub(): any {
  if (!installed) {
    const stubDir = path.resolve(__dirname, '../../node_modules/vscode');
    const entry = path.join(stubDir, 'index.js');
    if (!fs.existsSync(entry)) {
      fs.mkdirSync(stubDir, { recursive: true });
      fs.writeFileSync(path.join(stubDir, 'package.json'), JSON.stringify({ name: 'vscode', main: 'index.js' }));
      const helper = path.resolve(__dirname, 'vscode-stub.js');
      fs.writeFileSync(
        entry,
        `const { vscodeStub } = require(${JSON.stringify(helper)});\nmodule.exports = vscodeStub;\n`
      );
    }
    installed = true;
  }
  return vscodeStub;
}

/**
 * 极简 TextDocument 实现，覆盖被测代码用到的 lineAt/offsetAt/positionAt/getText。
 */
export class FakeDocument {
  private readonly text: string;
  private readonly lines: string[];
  private readonly lineStarts: number[] = [];
  /** 可选：模拟 VS Code TextDocument 的 version / uri，用于测试基于版本的缓存。 */
  public readonly version?: number;
  public readonly uri?: { toString(): string };
  /** 模拟 TextDocument.languageId，默认 vue，便于复用组件补全/悬停用例。 */
  public readonly languageId: string;

  constructor(text: string, options?: { version?: number; uri?: string; languageId?: string }) {
    this.text = text;
    this.version = options?.version;
    this.languageId = options?.languageId ?? 'vue';
    if (options?.uri !== undefined) {
      const uri = options.uri;
      this.uri = { toString: () => uri };
    }
    const rawLines = text.split('\n');
    this.lines = rawLines.map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
    let offset = 0;
    for (const raw of rawLines) {
      this.lineStarts.push(offset);
      offset += raw.length + 1;
    }
  }

  get lineCount(): number {
    return this.lines.length;
  }

  lineAt(line: number | { line: number }): any {
    const lineNumber = typeof line === 'number' ? line : line.line;
    return { text: this.lines[lineNumber], lineNumber };
  }

  offsetAt(position: { line: number; character: number }): number {
    return this.lineStarts[position.line] + position.character;
  }

  positionAt(offset: number): Position {
    let line = 0;
    for (let i = 0; i < this.lineStarts.length; i++) {
      if (this.lineStarts[i] <= offset) line = i;
      else break;
    }
    return new Position(line, offset - this.lineStarts[line]);
  }

  getText(range?: { start: { line: number; character: number }; end: { line: number; character: number } }): string {
    if (!range) return this.text;
    return this.text.substring(this.offsetAt(range.start), this.offsetAt(range.end));
  }

  getWordRangeAtPosition(position: { line: number; character: number }, regex?: RegExp): any {
    const lineText = this.lines[position.line] ?? '';
    const isWord = regex
      ? (ch: string | undefined) => !!ch && new RegExp(`^(?:${regex.source})$`).test(ch)
      : (ch: string | undefined) => !!ch && /[A-Za-z0-9_$]/.test(ch);
    if (!isWord(lineText[position.character]) && !isWord(lineText[position.character - 1])) {
      return null;
    }
    let start = position.character;
    while (start > 0 && isWord(lineText[start - 1])) start--;
    let end = position.character;
    while (end < lineText.length && isWord(lineText[end])) end++;
    return new Range(new Position(position.line, start), new Position(position.line, end));
  }
}
