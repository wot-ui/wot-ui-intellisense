import { test } from 'node:test';
import assert from 'node:assert/strict';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const {
  resetCliState,
  clearComponentCaches,
  RESET_GLOBAL_KEYS,
  RESET_WORKSPACE_KEYS,
} = require('../../src/services/reset-state');

function fakeMemento(): { data: Map<string, unknown>; update(key: string, value: unknown): Promise<void> } {
  const data = new Map<string, unknown>();
  return {
    data,
    update(key: string, value: unknown) {
      data.set(key, value);
      return Promise.resolve();
    },
  };
}

test('resetCliState：清空全局/工作区的相关状态键', async () => {
  const globalState = fakeMemento();
  const workspaceState = fakeMemento();
  globalState.data.set('wotUiCli.updateCheck', { notifiedVersion: '1.3.1' });
  globalState.data.set('other.key', 'keep');
  workspaceState.data.set('wotUiCli.dataSourceConsent', 'granted');
  workspaceState.data.set('unrelated', 1);

  await resetCliState(globalState, workspaceState);

  for (const key of RESET_GLOBAL_KEYS) {
    assert.equal(globalState.data.get(key), undefined, `全局键 ${key} 应被清空`);
  }
  for (const key of RESET_WORKSPACE_KEYS) {
    assert.equal(workspaceState.data.get(key), undefined, `工作区键 ${key} 应被清空`);
  }
  // 不相关的键要保留
  assert.equal(globalState.data.get('other.key'), 'keep');
  assert.equal(workspaceState.data.get('unrelated'), 1);
});

test('clearComponentCaches：清空 v1/v2/vx 三个缓存', () => {
  const cleared: string[] = [];
  clearComponentCaches({ clearVersionCache: (v: string) => cleared.push(v) });
  assert.deepEqual(cleared.sort(), ['v1', 'v2', 'vx']);
});
