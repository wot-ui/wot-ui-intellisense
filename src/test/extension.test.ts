import * as assert from 'assert';
import * as vscode from 'vscode';

// 集成测试：在真实 VS Code 宿主中运行（pnpm test / vscode-test）。
// 覆盖「扩展能激活」「核心命令已注册」两条关键路径。
const EXTENSION_ID = 'wot-ui.wot-ui-intellisense';

suite('Wot UI IntelliSense 集成', () => {
  test('扩展可激活', async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(extension, `应能发现扩展 ${EXTENSION_ID}`);
    await extension!.activate();
    assert.ok(extension!.isActive, '扩展应处于激活状态');
  });

  test('注册了核心命令', async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    await extension!.activate();
    const commands = await vscode.commands.getCommands(true);
    const expected = [
      'wot-ui-intellisense.switchDataSource',
      'wot-ui-intellisense.openWotStatus',
      'wot-ui-intellisense.openWotDoctor',
      'wot-ui-intellisense.resetState',
      'wot-ui-intellisense.showComponentDoc',
      'wot-ui-intellisense.insertDemo',
    ];
    for (const id of expected) {
      assert.ok(commands.includes(id), `缺少命令 ${id}`);
    }
  });
});
