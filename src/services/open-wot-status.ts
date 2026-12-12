import * as fs from 'fs';
import * as path from 'path';

export interface OpenWotStatus {
  cliVersion: string | null;
  mcpConfigured: boolean;
  skillInstalled: boolean;
  workspaceRoot: string | null;
}

const MCP_CONFIG_FILES = ['.vscode/mcp.json', '.mcp.json', '.cursor/mcp.json'];
const SKILL_FILES = ['.agents/skills/wot-ui-v2/SKILL.md', '.claude/skills/wot-ui-v2/SKILL.md'];

/** 工作区是否已配置指向 wot-ui 的 MCP Server（容忍 JSONC 注释，做宽松文本判断）。 */
export function detectMcpConfigured(workspaceRoot: string): boolean {
  for (const relative of MCP_CONFIG_FILES) {
    const file = path.join(workspaceRoot, relative);
    try {
      if (!fs.existsSync(file)) {
        continue;
      }
      const raw = fs.readFileSync(file, 'utf-8');
      if (/wot-ui/.test(raw) && /(mcpServers|servers|mcp)/.test(raw)) {
        return true;
      }
    } catch {
      // ignore unreadable config
    }
  }
  return false;
}

/** 工作区是否已安装 wot-ui-v2 Skill。 */
export function detectSkillInstalled(workspaceRoot: string): boolean {
  return SKILL_FILES.some((relative) => fs.existsSync(path.join(workspaceRoot, relative)));
}

/** 生成人类可读的状态摘要。 */
export function summarizeOpenWotStatus(status: OpenWotStatus): string {
  const lines = [
    `Open Wot CLI：${status.cliVersion ? `已安装 ${status.cliVersion}` : '未检测到'}`,
    `MCP 配置：${status.mcpConfigured ? '已配置' : '未配置'}`,
    `wot-ui-v2 Skill：${status.skillInstalled ? '已安装' : '未安装'}`,
  ];
  return lines.join('\n');
}
