/**
 * 从组件文档 markdown 中抽取一段简短介绍，用于 hover / 补全的 documentation。
 * 目的：不再把整篇 md（frontmatter、:::tip、代码块、表格）塞进缓存和悬浮框。
 */
export function extractSummary(markdown: string, maxLength = 160): string {
  let text = markdown.replace(/\r\n?/g, '\n');

  // 去掉 YAML frontmatter
  text = text.replace(/^---\n[\s\S]*?\n---\n/, '');
  // 去掉 fenced code block
  text = text.replace(/```[\s\S]*?```/g, '');

  const parts: string[] = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) {
      // 已经有正文后遇到空行，说明第一段结束
      if (parts.length > 0) {
        break;
      }
      continue;
    }
    // 跳过标题、容器语法、表格、引用、图片/链接行
    if (line.startsWith('#')) { continue; }
    if (line.startsWith(':::')) { continue; }
    if (line.startsWith('|')) { continue; }
    if (line.startsWith('>')) { continue; }
    if (/^!\[[^\]]*\]\([^)]*\)$/.test(line)) { continue; }
    if (/^\[[^\]]*\]\([^)]*\)$/.test(line)) { continue; }

    const cleaned = line
      .replace(/<[^>]+>/g, '')      // 内联 HTML
      .replace(/[*`]/g, '')         // 加粗 / 行内代码标记
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) {
      continue;
    }
    parts.push(cleaned);
    if (parts.join(' ').length >= maxLength) {
      break;
    }
  }

  const summary = parts.join(' ').replace(/\s+/g, ' ').trim();
  return summary.length > maxLength ? `${summary.slice(0, maxLength - 1)}…` : summary;
}
