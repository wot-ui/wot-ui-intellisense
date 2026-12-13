import * as vscode from "vscode";
import { WotUIProvider } from "./wot-ui-provider";
import { CssVarProvider } from "./css-var-provider";
import { ComponentCacheManager } from "../services/cache/cache-manager";

/** registerAll 返回的 provider 实例，供数据源切换等场景做缓存失效。 */
export interface RegisteredProviders {
  wotUIProvider: WotUIProvider;
  cssVarProvider: CssVarProvider;
}

/**
 * 注册 Wot UI 插件功能
 * 统一注册补全和悬停提供者
 */
export async function registerAll(context: vscode.ExtensionContext): Promise<RegisteredProviders | undefined> {
  try {
    // 创建统一的 Wot UI 提供者
    const wotUIProvider = new WotUIProvider(context);
    // 不限制 scheme：兼容远程（vscode-remote）/ Codespaces / 虚拟工作区，
    // 否则 Remote-SSH 等场景下不会触发补全与悬停。
    const selector: vscode.DocumentSelector = [
      { language: "vue" },
      { language: "html" },
      { language: "uvue" },
      { language: "typescript" },
      { language: "javascript" },
    ];

    // 注册补全提供者
    context.subscriptions.push(
      vscode.languages.registerCompletionItemProvider(
        selector,
        wotUIProvider,
        "<",
        "\n",
        "\t",
        " ",
        ":",
        "@",
        "#"
      )
    );

    // 注册悬停提供者
    context.subscriptions.push(
      vscode.languages.registerHoverProvider(selector, wotUIProvider)
    );

    // CSS 变量（来自 open-wot cssVars）：hover + 补全
    const cssVarProvider = new CssVarProvider(ComponentCacheManager.getInstance(context));
    context.subscriptions.push(
      vscode.languages.registerCompletionItemProvider(selector, cssVarProvider, "-")
    );
    context.subscriptions.push(
      vscode.languages.registerHoverProvider(selector, cssVarProvider)
    );

    console.log("✅ Wot UI 提供者注册完成");
    return { wotUIProvider, cssVarProvider };
  } catch (error) {
    console.error("[wot-ui-intellisense] Failed to register Wot UI provider:", error);
    return undefined;
  }
}
