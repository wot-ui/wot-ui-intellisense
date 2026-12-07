import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { MarkdownParser } from '../../src/services/parsers/MarkdownParser';
import { COMPONENT_MAP as V1_MAP, packageVersion as V1_PKG } from '../../src/version_comp_map/v1';
import { COMPONENT_MAP as V2_MAP, packageVersion as V2_PKG } from '../../src/version_comp_map/v2';
import { COMPONENT_MAP as VX_MAP, packageVersion as VX_PKG } from '../../src/version_comp_map/vx';
import type { ComponentData } from '../../src/types/component';

const ROOT = path.resolve(__dirname, '../../../');

type Version = 'v1' | 'v2' | 'vx';

interface VersionCase {
  version: Version;
  map: typeof V1_MAP;
  pkg: string;
}

const VERSIONS: VersionCase[] = [
  { version: 'v1', map: V1_MAP, pkg: V1_PKG },
  { version: 'v2', map: V2_MAP, pkg: V2_PKG },
  { version: 'vx', map: VX_MAP, pkg: VX_PKG },
];

const SECTIONS: Array<{ key: 'props' | 'events' | 'slots' | 'externalClasses'; titles: string[] }> = [
  { key: 'props', titles: ['Attributes'] },
  { key: 'events', titles: ['Events'] },
  { key: 'slots', titles: ['Slots', 'Slot'] },
  { key: 'externalClasses', titles: ['外部样式类'] },
];

function docPath(version: Version, file: string): string {
  return path.join(ROOT, 'component', version, `${file}.md`);
}

function readDoc(version: Version, file: string): string {
  return fs.readFileSync(docPath(version, file), 'utf-8');
}

function parse(
  version: Version,
  file: string,
  tag: string,
  docSource: string | undefined,
  pkg: string,
  aliases?: string[]
): ComponentData {
  const data = new MarkdownParser(version).parseComponent(readDoc(version, file), tag, pkg, docSource, aliases);
  assert.ok(data, `解析失败: ${version}/${file} (${tag})`);
  return data!;
}

/** 文档里是否存在该组件的专属小节（## / ### + Pascal / Pascal Spaced + 标题）且该小节内确实有表格 */
function hasComponentSection(content: string, componentName: string, title: string): boolean {
  const words = componentName
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  const pascal = words.join('');
  const spaced = words.join(' ');
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`^#{2,4}\\s+${pascal}\\s+${escaped}\\s*$`, 'im'),
    new RegExp(`^#{2,4}\\s+${spaced}\\s+${escaped}\\s*$`, 'im'),
  ];
  for (const re of patterns) {
    const match = re.exec(content);
    if (!match || match.index === undefined) {
      continue;
    }
    const afterHeading = content.slice(match.index);
    const headingLineBreak = afterHeading.indexOf('\n');
    const body = headingLineBreak === -1 ? '' : afterHeading.slice(headingLineBreak + 1);
    const nextHeading = body.search(/\n#{2,4}\s/);
    const sectionBody = nextHeading === -1 ? body : body.slice(0, nextHeading);
    // 只有小节里真的有表格才断言必须解析出数据（有些小节是纯文字，如“不提供公开插槽”）
    if (/(^|\n)\s*\|.*\|/.test(sectionBody)) {
      return true;
    }
  }
  return false;
}

function namesOf(items: Array<{ name?: string }> | undefined): string[] {
  return (items ?? []).map((item) => item.name ?? '');
}

test('全量解析：所有版本所有组件都能解析，且属性/事件/插槽/外部样式类无空名称', () => {
  for (const { version, map, pkg } of VERSIONS) {
    for (const config of map) {
      const tag = config.tag.replace(/^wd-/, '');
      const file = config.docSource || tag;

      assert.ok(fs.existsSync(docPath(version, file)), `${version} ${tag} 缺少文档 ${file}.md`);
      const content = readDoc(version, file);
      const data = parse(version, file, tag, config.docSource, pkg, config.headingAliases);

      if (tag.startsWith('use') || config.isHook) {
        assert.ok(data.hookInfo, `${version} ${tag} 未解析为 Hook`);
        continue;
      }

      const buckets: Record<string, Array<{ name?: string }>> = {
        props: data.props ?? [],
        events: data.events ?? [],
        slots: data.slots ?? [],
        externalClasses: data.externalClasses ?? [],
      };

      for (const [bucket, items] of Object.entries(buckets)) {
        for (const item of items) {
          assert.ok(item.name && item.name.trim().length > 0, `${version} ${tag} 的 ${bucket} 存在空名称`);
        }
      }

      for (const structure of data.dataStructures ?? []) {
        for (const field of structure.fields) {
          assert.ok(field.name && field.name.trim().length > 0, `${version} ${tag} 数据结构 ${structure.name} 存在空字段名`);
        }
      }

      // 文档中若存在该组件的专属小节，对应数据必须解析出来（覆盖共用文档 / ### 级子组件小节）
      for (const section of SECTIONS) {
        const hasSection = section.titles.some((title) => hasComponentSection(content, tag, title));
        if (!hasSection) {
          continue;
        }
        const parsed = (data[section.key] ?? []) as Array<{ name?: string }>;
        assert.ok(
          parsed.length > 0,
          `${version} ${tag} 文档有专属 ${section.titles.join('/')} 小节，但解析结果为空（doc=${file}）`
        );
      }
    }
  }
});

test('共用文档：子组件各取自己的小节，不会串味', () => {
  const cell = parse('v2', 'cell', 'cell', 'cell', V2_PKG);
  const cellGroup = parse('v2', 'cell', 'cell-group', 'cell', V2_PKG);
  assert.ok(namesOf(cell.props).length > 0);
  assert.ok(namesOf(cellGroup.props).length > 0);
  assert.notDeepEqual(namesOf(cell.props), namesOf(cellGroup.props), 'cell 与 cell-group 不应得到完全相同的属性');
  assert.ok(namesOf(cellGroup.props).includes('border'), 'cell-group 应包含自身属性 border');

  const table = parse('v2', 'table', 'table', 'table', V2_PKG);
  const column = parse('v2', 'table', 'table-column', 'table', V2_PKG);
  assert.ok(namesOf(table.props).includes('data'));
  assert.ok(namesOf(column.props).includes('prop'));
  assert.ok(!namesOf(column.props).includes('data'), 'table-column 不应继承 table 的大表属性');

  // v1 table-col 的文档小节名是 TableColumn（名称不固定），不能回落成 table 的属性
  const v1Table = parse('v1', 'table', 'table', undefined, V1_PKG);
  const v1Col = parse('v1', 'table', 'table-col', 'table', V1_PKG, ['TableColumn']);
  assert.ok(namesOf(v1Table.props).includes('data'));
  assert.ok(namesOf(v1Col.props).includes('prop'), 'v1 table-col 应命中 TableColumn 小节');
  assert.ok(!namesOf(v1Col.props).includes('data'), 'v1 table-col 不应继承 table 的属性');

  // v2 swiper-nav 的文档小节名是 SwiperIndicator
  const swiper = parse('v2', 'swiper', 'swiper', undefined, V2_PKG);
  const swiperNav = parse('v2', 'swiper', 'swiper-nav', 'swiper', V2_PKG, ['SwiperNav', 'SwiperIndicator']);
  assert.ok(namesOf(swiper.props).includes('autoplay'));
  assert.ok(namesOf(swiperNav.props).includes('indicator-position'), 'v2 swiper-nav 应命中 SwiperIndicator 小节');
  assert.ok(!namesOf(swiperNav.props).includes('autoplay'), 'v2 swiper-nav 不应继承 swiper 的属性');
});

test('### 级子组件小节：form-item / swiper-nav / drop-menu-item 可解析', () => {
  const formItem = parse('v2', 'form', 'form-item', 'form', V2_PKG);
  assert.ok(namesOf(formItem.props).length >= 20, 'v2 form-item 应解析出自身属性');

  const swiperNav = parse('vx', 'swiper', 'swiper-nav', 'swiper', VX_PKG);
  assert.ok(namesOf(swiperNav.props).length >= 5, 'vx swiper-nav 应解析出自身属性');
  assert.ok(namesOf(swiperNav.events).length >= 1, 'vx swiper-nav 应解析出事件');

  const dropMenu = parse('vx', 'drop-menu', 'drop-menu', 'drop-menu', VX_PKG);
  const dropMenuItem = parse('vx', 'drop-menu', 'drop-menu-item', 'drop-menu', VX_PKG);
  assert.ok(namesOf(dropMenu.props).length > 0);
  assert.ok(namesOf(dropMenuItem.events).length >= 3, 'vx drop-menu-item 应解析出事件');
});

test('回归：v1 无 docSource 的组件也能按「## Xxx Attributes」解析', () => {
  const tabs = parse('v1', 'tabs', 'tabs', undefined, V1_PKG);
  assert.ok(namesOf(tabs.props).length >= 15, 'v1 tabs 属性应被解析');
  assert.ok(namesOf(tabs.events).length >= 3, 'v1 tabs 事件应被解析');

  const grid = parse('v1', 'grid', 'grid', undefined, V1_PKG);
  assert.ok(namesOf(grid.props).length >= 7, 'v1 grid 属性应被解析');

  const radio = parse('v1', 'radio', 'radio', undefined, V1_PKG);
  assert.ok(namesOf(radio.props).length >= 4, 'v1 radio 属性应被解析');

  const dropMenu = parse('v1', 'drop-menu', 'drop-menu', undefined, V1_PKG);
  assert.ok(namesOf(dropMenu.props).length >= 4, 'v1 drop-menu 属性应被解析');
  const dropMenuItem = parse('v1', 'drop-menu', 'drop-menu-item', 'drop-menu', V1_PKG, ['DropMenuItem', 'DropdownItem']);
  assert.ok(namesOf(dropMenuItem.events).length >= 5, 'v1 drop-menu-item 事件应命中 DropdownItem 小节');
});

test('回归：事件表头 事件名 / 方法名、插槽表头 插槽名称 都能识别名称', () => {
  const notify = parse('v1', 'notify', 'notify', undefined, V1_PKG);
  assert.ok(namesOf(notify.events).includes('click'), 'v1 notify 事件应包含 click');

  const gridItem = parse('v1', 'grid', 'grid-item', 'grid', V1_PKG);
  assert.ok(namesOf(gridItem.events).includes('itemclick'), 'v1 grid-item 事件应包含 itemclick');

  const resize = parse('v1', 'resize', 'resize', undefined, V1_PKG);
  assert.deepEqual(namesOf(resize.slots), ['default'], 'v1 resize 插槽名应为 default');
});

test('组件 Methods：bar-code 解析出 exportImage，且所有方法无空名称', () => {
  const barcode = parse('v2', 'bar-code', 'bar-code', undefined, V2_PKG);
  assert.ok(
    namesOf(barcode.methods).includes('exportImage'),
    `v2 bar-code 方法应包含 exportImage，实际：${namesOf(barcode.methods).join(',')}`
  );

  for (const { version, map, pkg } of VERSIONS) {
    for (const config of map) {
      const tag = config.tag.replace(/^wd-/, '');
      if (tag.startsWith('use') || config.isHook) {
        continue;
      }
      const file = config.docSource || tag;
      const data = parse(version, file, tag, config.docSource, pkg, config.headingAliases);
      for (const method of data.methods ?? []) {
        assert.ok(
          method.name && method.name.trim().length > 0,
          `${version} ${tag} 方法存在空名称`
        );
      }
    }
  }
});
