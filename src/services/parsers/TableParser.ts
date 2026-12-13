// src/parsers/TableParser.ts

import { TableMappings, TableType } from './table-mappings';

export interface ParsedTable {
  type: 'props' | 'events' | 'slots' | 'externalClasses';
  headers: string[];
  rows: Record<string, string>[];
}

export interface ParsedHookTable {
  header: string;
  rows: Record<string, string>[];
}

export interface SectionParseOptions {
  /** 文档小节标题里可能使用的其它组件名（别名），如 DropdownItem / TableColumn / SwiperIndicator */
  extraNames?: string[];
  /** 是否为共用文档里的子组件：子组件优先匹配自己的小节，不应回落到父组件的通用标题 */
  subComponent?: boolean;
}

export class TableParser {
  /**
   * 解析指定标题下的表格
   * @param content 包含表格的文本内容
   * @param sectionTitle 表格标题
   * @param componentName 组件名，用于匹配子组件表格（可选）
   * @returns 解析后的表格数据
   */
  static parseTable(
    content: string,
    sectionTitle: string,
    componentName?: string,
    options?: SectionParseOptions
  ): ParsedTable | null {
    const tableData = this.extractTable(content, sectionTitle, componentName, options);
    if (!tableData) {return null;}

    const { headers, rows } = tableData;
    const type = this.detectTableType(sectionTitle, headers);
    const columnMap = this.buildColumnMap(headers, type);

    const parsedRows = rows.map(row => {
      const obj: Record<string, string> = {};
      for (const [field, index] of columnMap.entries()) {
        if (index < row.length && row[index]) {
          obj[field] = row[index];
        }
      }
      return obj;
    }).filter(row => Object.keys(row).length > 0);

    return { type, headers, rows: parsedRows };
  }

  /**
   * 解析 Hook 表格（Options/Methods）
   * @param content 包含 Hook 表格的文本内容
   * @returns 解析后的 Hook 表格数据
   */
  static parseHookTables(content: string): ParsedHookTable[] {
    const tables: ParsedHookTable[] = [];
    const lines = content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const isOptions = line.startsWith('###') && (line.includes('Options') || line.includes('参数'));
      const isMethods = line.startsWith('###') && (line.includes('Methods') || line.includes('方法'));

      if (isOptions || isMethods) {
        const header = line.replace(/^###\s+/, '');
        const tableData = this.extractTableFromLines(lines, i + 1);

        if (tableData && tableData.rows.length > 0) {
          // 根据是 Options 还是 Methods 选择映射
          const mapping = isOptions ? TableMappings.hookOptions : TableMappings.hookMethods;
          const columnMap = this.buildColumnMapWithMapping(tableData.headers, mapping);

          const parsedRows = tableData.rows.map(row => {
            const obj: Record<string, string> = {};
            for (const [field, index] of columnMap.entries()) {
              if (index < row.length) {
                obj[field] = row[index];
              }
            }
            return obj;
          });

          tables.push({ header, rows: parsedRows });
        }
      }
    }

    return tables;
  }

  /**
   * 解析数据结构表格
   * @param content 包含数据结构表格的文本内容
   * @returns 解析后的数据结构表格数据
   */
  static parseDataStructureTables(content: string): { name: string; rows: Record<string, string>[] }[] {
    const result: { name: string; rows: Record<string, string>[] }[] = [];
    // 兼容 CRLF 与 ###/## 两种标题层级，且最后一节可到文件末尾
    const normalized = content.replace(/\r\n?/g, '\n');
    const regex = /(?:^|\n)#{2,3}\s+(.*?数据结构)\s*\n+([\s\S]*?)(?=\n#{2,3}\s|\n\[|$)/g;
    let match;

    while ((match = regex.exec(normalized)) !== null) {
      const structureName = match[1].trim();
      const tableContent = match[2];
      const tableData = this.parseMarkdownTable(tableContent);

      if (tableData && tableData.rows.length > 0) {
        const columnMap = this.buildColumnMapWithMapping(tableData.headers, TableMappings.dataStructure);
        const parsedRows = tableData.rows.map(row => {
          const obj: Record<string, string> = {};
          for (const [field, index] of columnMap.entries()) {
            if (index < row.length) {
              obj[field] = row[index];
            }
          }
          return obj;
        });

        result.push({ name: structureName, rows: parsedRows });
      }
    }

    return result;
  }

  /**
   * 解析组件 Methods 表格（`## <Comp> Methods` / `### Methods` / `## 方法`）。
   * 结构与 Hook Methods 一致：方法名 / 说明 / 参数 / 返回值。
   */
  static parseComponentMethodRows(
    content: string,
    componentName?: string,
    options?: SectionParseOptions
  ): Record<string, string>[] {
    for (const title of ['Methods', '方法']) {
      const index = this.findSectionIndex(content, title, componentName, options);
      if (index === -1) { continue; }

      const sectionContent = content.substring(index);
      const headingLineBreak = sectionContent.indexOf('\n');
      const body = headingLineBreak === -1 ? '' : sectionContent.slice(headingLineBreak + 1);
      const nextHeading = body.search(/\n#{2,4}[ \t]/);
      const tableContent = nextHeading === -1 ? body : body.slice(0, nextHeading);
      const tableData = this.parseMarkdownTable(tableContent);
      if (!tableData || tableData.rows.length === 0) { continue; }

      const columnMap = this.buildColumnMapWithMapping(tableData.headers, TableMappings.hookMethods);
      const rows = tableData.rows.map((row) => {
        const obj: Record<string, string> = {};
        for (const [field, idx] of columnMap.entries()) {
          if (idx < row.length && row[idx]) {
            obj[field] = row[idx];
          }
        }
        return obj;
      }).filter((obj) => Object.keys(obj).length > 0);

      if (rows.length > 0) { return rows; }
    }
    return [];
  }

  /**
   * 提取表格内容
   * @param content 包含表格的文本内容
   * @param sectionTitle 表格标题
   * @param componentName 组件名（可选）
   * @returns 解析后的表格数据
   */
  private static extractTable(
    content: string,
    sectionTitle: string,
    componentName?: string,
    options?: SectionParseOptions
  ): { headers: string[]; rows: string[][] } | null {
    const sectionIndex = this.findSectionIndex(content, sectionTitle, componentName, options);
    if (sectionIndex === -1) {return null;}

    const sectionContent = content.substring(sectionIndex);
    // 跳过当前标题行，避免“## / ###”自身被当成下一个章节；再定位下一个 2~4 级标题。
    const headingLineBreak = sectionContent.indexOf('\n');
    const body = headingLineBreak === -1 ? '' : sectionContent.slice(headingLineBreak + 1);
    const nextHeading = body.search(/\n#{2,4}[ \t]/);
    const tableContent = nextHeading === -1 ? body : body.slice(0, nextHeading);

    return this.parseMarkdownTable(tableContent);
  }

  /**
   * 从行数组中提取表格
   * @param lines 文本行数组
   * @param startIndex 开始索引
   * @returns 解析后的表格数据
   */
  private static extractTableFromLines(
    lines: string[],
    startIndex: number
  ): { headers: string[]; rows: string[][] } | null {
    const tableData: string[][] = [];

    for (let i = startIndex; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith('|') && line.endsWith('|')) {
        const cells = this.parseTableRow(line.slice(1, -1));
        const isSeparator = /^[\s|-]+$/.test(line.replace(/\|/g, '').trim());
        if (!isSeparator) {
          tableData.push(cells);
        }
      } else if (line.startsWith('###') || line.startsWith('##') || line.startsWith('#')) {
        break;
      }
    }

    if (tableData.length === 0) {return null;}

    return {
      headers: tableData[0],
      rows: tableData.slice(1)
    };
  }

  /**
   * 解析 Markdown 表格
   * @param content 包含 Markdown 表格的文本内容
   * @returns 解析后的表格数据
   */
  private static parseMarkdownTable(content: string): { headers: string[]; rows: string[][] } | null {
    const lines = content.split('\n');
    const tableData: string[][] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith('|') && line.endsWith('|')) {
        let j = i;
        while (j < lines.length && lines[j].trim().startsWith('|') && lines[j].trim().endsWith('|')) {
          const row = lines[j].trim();
          const isSeparator = /^[\s|-]+$/.test(row.replace(/\|/g, '').trim());
          if (!isSeparator) {
            const cells = this.parseTableRow(row.slice(1, -1));
            tableData.push(cells);
          }
          j++;
        }
        break;
      }
    }

    if (tableData.length === 0) {return null;}

    return {
      headers: tableData[0],
      rows: tableData.slice(1)
    };
  }

  /**
   * 解析表格行
   * @param row 表格行文本
   * @returns 单元格数组
   */
  private static parseTableRow(row: string): string[] {
    const cells: string[] = [];
    let currentCell = '';
    let inEscape = false;

    for (let i = 0; i < row.length; i++) {
      const char = row[i];
      if (inEscape) {
        currentCell += char;
        inEscape = false;
      } else if (char === '\\') {
        inEscape = true;
      } else if (char === '|') {
        cells.push(currentCell.trim());
        currentCell = '';
      } else {
        currentCell += char;
      }
    }

    if (currentCell.trim()) {
      cells.push(currentCell.trim());
    }

    return cells;
  }

  /**
   * 查找章节位置
   * 父组件：组件名+标题 > 通用标题 > 模糊匹配
   * 子组件（共用文档）：组件名/别名+标题 > 模糊匹配 > 通用标题
   *   —— 子组件不能用父组件的通用标题兜底，否则会把父组件属性错当成子组件属性。
   * @param content 文本内容
   * @param sectionTitle 章节标题
   * @param componentName 组件名（可选）
   * @param options 额外组件名别名 / 是否子组件
   * @returns 章节索引，-1 表示未找到
   */
  private static findSectionIndex(
    content: string,
    sectionTitle: string,
    componentName?: string,
    options?: SectionParseOptions
  ): number {
    const escapedTitle = sectionTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const names = [componentName, ...(options?.extraNames ?? [])].filter(
      (name): name is string => Boolean(name)
    );
    const candidates = names.map((name) => {
      const words = name
        .split(/[-\s]+/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
      return { pascal: words.join(''), spaced: words.join(' ') };
    });

    const matchSpecific = (): number => {
      for (const { pascal, spaced } of candidates) {
        let index = content.search(new RegExp(`#{2,3}\\s+${pascal}\\s+${escapedTitle}`, 'i'));
        if (index === -1 && spaced !== pascal) {
          index = content.search(new RegExp(`#{2,3}\\s+${spaced}\\s+${escapedTitle}`, 'i'));
        }
        if (index !== -1) {
          return index;
        }
      }
      return -1;
    };

    const matchGeneric = (): number =>
      content.search(new RegExp(`#{2,3}\\s+${escapedTitle}`, 'i'));

    const matchFuzzy = (): number => {
      for (const { pascal } of candidates) {
        if (!pascal) {
          continue;
        }
        const index = content.search(new RegExp(`#{2,3}\\s+.*?${pascal}.*?${escapedTitle}`, 'i'));
        if (index !== -1) {
          return index;
        }
      }
      return -1;
    };

    if (options?.subComponent) {
      // 子组件：先精确，再按组件名模糊（如 TableCol 命中 TableColumn），最后才考虑通用标题
      return [matchSpecific(), matchFuzzy(), matchGeneric()].find((index) => index !== -1) ?? -1;
    }

    // 父组件 / 独立组件：先精确，再通用标题，最后模糊兜底
    return [matchSpecific(), matchGeneric(), matchFuzzy()].find((index) => index !== -1) ?? -1;
  }

  /**
   * 构建列映射（根据表格类型）
   * @param headers 表头数组
   * @param tableType 表格类型
   * @returns 列映射 Map
   */
  private static buildColumnMap(headers: string[], tableType: TableType): Map<string, number> {
    const mapping = TableMappings[tableType];
    return this.buildColumnMapWithMapping(headers, mapping);
  }

  /**
   * 构建列映射（使用自定义映射）
   * @param headers 表头数组
   * @param mapping 自定义映射配置
   * @returns 列映射 Map
   */
  private static buildColumnMapWithMapping(
    headers: string[],
    mapping: Record<string, readonly string[]>
  ): Map<string, number> {
    const map = new Map<string, number>();

    headers.forEach((header, index) => {
      const normalizedHeader = header.trim();
      for (const [field, names] of Object.entries(mapping)) {
        if (names.some(name => name === normalizedHeader)) {
          map.set(field, index);
          break;
        }
      }
    });

    return map;
  }

  /**
   * 检测表格类型
   * @param sectionTitle 章节标题
   * @param headers 表头数组
   * @returns 表格类型
   */
  private static detectTableType(
    sectionTitle: string,
    headers: string[]
  ): 'props' | 'events' | 'slots' | 'externalClasses' {
    const title = sectionTitle.toLowerCase();
    const headerStr = headers.join('|').toLowerCase();

    if (title.includes('event') || headerStr.includes('事件')) {
      return 'events';
    }
    if (title.includes('slot') || headerStr.includes('插槽')) {
      return 'slots';
    }
    if (title.includes('外部样式') || headerStr.includes('external')) {
      return 'externalClasses';
    }
    return 'props';
  }
}
