# Open Wot × Wot UI IntelliSense 联动路线图

> 分支：`codex/feat-openwot-integration`
> 说明：基于已接入的 open-wot 数据源中间件（`src/services/data/doc-source.ts`）继续扩展。

## A. 数据能力（用上 open-wot 的 demos 等字段）
- [x] A1 CSS 变量：补全 + hover（兼容 v2 `--wot-*` 与 vx 驼峰+token 两种形态；open-wot v1.3.1 已修复 v2.5.x 的 cssVars，全版本生效）
- [x] A2 Demo 示例：命令/hover 一键插入示例（数据来自 open-wot `demos`）
- [ ] A3 组件文档中心（Webview/TreeView 浏览 + 搜索）— 暂缓/不做：与官方文档站、hover 文档重复，webview 维护成本高
- [ ] A4 设计 Token 浏览面板 — 暂缓/不做：CSS 变量已有补全 + hover，独立面板重复；如需可做低成本 QuickPick 插入

## B. 诊断与代码智能
- [x] B1 未知属性 + 拼写纠错（Did-you-mean）
- [x] B2 未知组件标签诊断
- [x] B3 升级差异检查（「Wot UI: 版本差异检查」命令，对比两版本快照的组件/属性/事件/插槽/CSS 变量增删改，输出 Markdown 报告）
- [ ] B4 ~~Changelog 联动（hover 显示版本变更）~~ — 不做：open-wot 的 `since` 仅为快照版本（实测恒等于请求版本，如全部 2.5.1），非真实引入版本，数据不可信；待上游提供真实 since 再议
- [ ] B5 Usage 分析（最常用/未使用组件）— 暂缓/不做：偏题、演示型，实际开发价值低

## C. CLI / MCP / Skills 生态融合
- [x] C1 一键接入 Open Wot（`wot agent init`，复制/终端打开命令）
- [x] C2 MCP 配置状态检查
- [x] C3 Skills/Instructions 安装状态
- [x] C4 `wot doctor` 结果可视化（「Wot UI: Open Wot 诊断」命令，运行 `wot doctor --format json` 并渲染为 Markdown 报告）

## D. 版本与一致性
- [x] D1 三方版本对齐（状态栏 tooltip 显示数据来源 + 「Wot UI: 版本信息」命令，含漂移提示）
- [x] D2 ~~Monorepo 版本面板~~（裁剪：按文件解析版本的按需切换已覆盖核心诉求，聚合面板价值低，不做）
- [x] D3 数据更新提示（数据版本变化时提示「已重建」；激活/刷新时按 mtime 签名自动重建）

## 已完成（前置）
- [x] 数据源中间件（open-wot `data` 优先、按项目版本择优、失败回退内置）
- [x] CLI 更新提醒 + 未安装时一次性安装建议
- [x] doc-source / update-check 单测

## 决策记录
- 2026-12：A3 / A4 / B4 / B5 暂缓或不做（原因见上）；暂不发布，优先把现有核心能力做稳。
