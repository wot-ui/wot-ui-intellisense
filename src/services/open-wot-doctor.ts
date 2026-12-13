export type DoctorStatus = 'pass' | 'warn' | 'fail';

export interface DoctorCheckView {
  name: string;
  status: DoctorStatus;
  message: string;
  suggestion?: string;
}

export interface DoctorView {
  dir: string;
  checks: DoctorCheckView[];
}

const STATUS_ICON: Record<DoctorStatus, string> = {
  pass: '✅',
  warn: '⚠️',
  fail: '❌',
};

/** 解析 `wot doctor --format json` 的输出；非法时返回 null。 */
export function parseDoctorReport(raw: string): DoctorView | null {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.checks)) {
      return null;
    }
    const checks: DoctorCheckView[] = parsed.checks.map((check: unknown) => {
      const item = check as Record<string, unknown>;
      const status = item.status;
      return {
        name: String(item.name ?? ''),
        status: status === 'pass' || status === 'warn' || status === 'fail' ? status : 'warn',
        message: String(item.message ?? ''),
        suggestion: item.suggestion ? String(item.suggestion) : undefined,
      };
    });
    return { dir: String(parsed.dir ?? ''), checks };
  } catch {
    return null;
  }
}

/** 生成 Markdown 形式的诊断报告。 */
export function formatDoctorMarkdown(view: DoctorView): string {
  const summary: Record<DoctorStatus, number> = { pass: 0, warn: 0, fail: 0 };
  for (const check of view.checks) {
    summary[check.status] += 1;
  }
  const lines = ['# Wot UI Doctor 诊断报告', ''];
  if (view.dir) {
    lines.push(`> 目录：${view.dir}`, '');
  }
  lines.push(`✅ 通过 ${summary.pass} · ⚠️ 警告 ${summary.warn} · ❌ 失败 ${summary.fail}`, '');
  if (!view.checks.length) {
    lines.push('没有诊断项。');
    return lines.join('\n');
  }
  for (const check of view.checks) {
    const icon = STATUS_ICON[check.status] ?? '⚠️';
    lines.push(`- ${icon} **${check.name}**: ${check.message}`);
    if (check.suggestion) {
      lines.push(`  - 💡 建议：${check.suggestion}`);
    }
  }
  return lines.join('\n');
}
