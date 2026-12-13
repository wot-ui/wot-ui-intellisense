import * as vscode from 'vscode';
import { ComponentCacheManager } from '../services/cache/cache-manager';
import { ExtensionState } from '../services/state';

interface DemoPick {
  label: string;
  description: string;
  detail?: string;
}

function normalizeComponentName(arg: unknown): string | undefined {
  const raw = Array.isArray(arg) ? arg[0] : arg;
  if (typeof raw !== 'string' || !raw) {
    return undefined;
  }
  return raw.replace(/^wd-/, '');
}

/** 注册「插入组件示例」命令：QuickPick 选组件 → 选示例 → 插入代码到光标处。 */
export function registerInsertDemoCommand(
  context: vscode.ExtensionContext,
  cacheManager: ComponentCacheManager
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('wot-ui-intellisense.insertDemo', async (arg?: unknown) => {
      const version = ExtensionState.getInstance().getActiveVersion();
      if (!version) {
        vscode.window.showInformationMessage('Wot UI: 尚未检测到版本，暂无可插入的示例');
        return;
      }

      let componentName = normalizeComponentName(arg);
      if (!componentName) {
        const picks: DemoPick[] = [];
        for (const name of cacheManager.getCachedComponents(version)) {
          if (name.startsWith('use-')) {
            continue;
          }
          const data = cacheManager.getComponentData(version, name);
          if (data?.demos?.length) {
            picks.push({ label: name, description: `${data.demos.length} 个示例` });
          }
        }
        if (!picks.length) {
          vscode.window.showInformationMessage(
            '当前没有可用示例（内置数据不含 demos；安装/升级 Open Wot 后可获得）'
          );
          return;
        }
        const chosen = await vscode.window.showQuickPick(picks, { placeHolder: '选择要插入示例的组件' });
        if (!chosen) {
          return;
        }
        componentName = chosen.label;
      }

      const data = cacheManager.getComponentData(version, componentName);
      const demos = data?.demos ?? [];
      if (!demos.length) {
        vscode.window.showInformationMessage(`组件 ${componentName} 暂无示例代码`);
        return;
      }

      const demoPick = await vscode.window.showQuickPick(
        demos.map((demo) => ({
          label: demo.title || demo.name,
          description: demo.name,
          detail: demo.code?.split('\n')[0] ?? '',
        })),
        { placeHolder: '选择示例' }
      );
      if (!demoPick) {
        return;
      }
      const demo = demos.find((item) => (item.title || item.name) === demoPick.label) ?? demos[0];

      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage('请先打开一个编辑器再插入示例');
        return;
      }
      await editor.edit((builder) => builder.insert(editor.selection.active, demo.code));
    })
  );
}
