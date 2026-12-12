import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  detectMcpConfigured,
  detectSkillInstalled,
  summarizeOpenWotStatus,
} from '../../src/services/open-wot-status';

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wot-status-'));
}

test('detectMcpConfigured：识别 .vscode/mcp.json 中的 wot-ui', () => {
  const root = tmp();
  assert.equal(detectMcpConfigured(root), false);
  fs.mkdirSync(path.join(root, '.vscode'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.vscode', 'mcp.json'),
    JSON.stringify({ servers: { 'wot-ui': { command: 'npx' } } })
  );
  assert.equal(detectMcpConfigured(root), true);
});

test('detectMcpConfigured：无 wot-ui 的配置视为未配置', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.vscode'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.vscode', 'mcp.json'),
    JSON.stringify({ servers: { other: { command: 'x' } } })
  );
  assert.equal(detectMcpConfigured(root), false);
});

test('detectSkillInstalled：识别 .agents/skills/wot-ui-v2', () => {
  const root = tmp();
  assert.equal(detectSkillInstalled(root), false);
  const skillDir = path.join(root, '.agents', 'skills', 'wot-ui-v2');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# skill');
  assert.equal(detectSkillInstalled(root), true);
});

test('summarizeOpenWotStatus：输出人类可读摘要', () => {
  const text = summarizeOpenWotStatus({
    cliVersion: '1.4.0',
    mcpConfigured: true,
    skillInstalled: false,
    workspaceRoot: '/x',
  });
  assert.match(text, /已安装 1\.4\.0/);
  assert.match(text, /MCP 配置：已配置/);
  assert.match(text, /Skill：未安装/);
});
