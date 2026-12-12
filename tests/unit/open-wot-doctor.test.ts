import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDoctorReport, formatDoctorMarkdown } from '../../src/services/open-wot-doctor';

test('parseDoctorReport：解析 json 报告并归一化状态', () => {
  const raw = JSON.stringify({
    dir: '/proj',
    checks: [
      { name: 'wot-ui-installed', status: 'pass', message: 'ok' },
      { name: 'config', status: 'fail', message: 'missing', suggestion: 'add config' },
      { name: 'weird', status: 'unknown', message: 'x' },
    ],
  });
  const view = parseDoctorReport(raw);
  assert.ok(view);
  assert.equal(view!.dir, '/proj');
  assert.equal(view!.checks.length, 3);
  assert.equal(view!.checks[1].status, 'fail');
  assert.equal(view!.checks[1].suggestion, 'add config');
  // 未知状态归一化为 warn
  assert.equal(view!.checks[2].status, 'warn');
});

test('parseDoctorReport：非法输出返回 null', () => {
  assert.equal(parseDoctorReport('not json'), null);
  assert.equal(parseDoctorReport(JSON.stringify({ foo: 1 })), null);
});

test('formatDoctorMarkdown：输出汇总、图标与建议', () => {
  const md = formatDoctorMarkdown({
    dir: '/proj',
    checks: [
      { name: 'a', status: 'pass', message: 'ok' },
      { name: 'b', status: 'warn', message: 'careful' },
      { name: 'c', status: 'fail', message: 'bad', suggestion: 'fix it' },
    ],
  });
  assert.match(md, /# Wot UI Doctor 诊断报告/);
  assert.match(md, /✅ 通过 1 · ⚠️ 警告 1 · ❌ 失败 1/);
  assert.match(md, /✅ \*\*a\*\*/);
  assert.match(md, /❌ \*\*c\*\*: bad/);
  assert.match(md, /建议：fix it/);
});

test('formatDoctorMarkdown：无诊断项时给出提示', () => {
  const md = formatDoctorMarkdown({ dir: '', checks: [] });
  assert.match(md, /没有诊断项/);
});
