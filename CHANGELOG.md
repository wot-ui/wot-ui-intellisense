# 更新日志 


### [0.0.9](https://github.com/wot-ui/wot-ui-intellisense/compare/v0.0.8...v0.0.9) (2026-12-13)

### ✨ Features | 新功能

* 接入 Open Wot 数据源：优先使用 `@wot-ui/cli`（`wot`）提供的组件文档、示例与 CSS 变量，按项目版本严格对齐（精确版本 → 最新 → 内置兜底），无文档的内部组件不纳入
* 数据源可切换（`auto` / `cli` / `builtin`）：初始化后台询问是否接入并按项目记忆；状态栏显示当前版本与数据源；CLI 有新版本时提醒更新，v2/vx 未安装时给出一次性安装建议
* 工作区未受信任（受限模式）时自动降级为内置数据，不执行工作区内 CLI
* 支持 CSS 变量补全与悬停（v2 与 X `theme-vars` 驼峰主题变量）
* 新增 `Wot UI: 版本信息`、`Wot UI: Open Wot 状态`、`Wot UI: 切换数据源`、`Wot UI: 重置缓存与提示状态`、`Wot UI: 接入 Open Wot`、`Wot UI: 插入组件示例` 等命令，以及 `wot doctor` 诊断可视化


### [0.0.8](https://github.com/wot-ui/wot-ui-intellisense/compare/v0.0.7...v0.0.8) (2026-12-07)


### ✏️ Documentation | 文档

* 同步更新 Wot UI v2 组件文档，新增 bar-code / qr-code / rich-text ([c613455](https://github.com/wot-ui/wot-ui-intellisense/commit/c6134556aa0813c7feee6f0d9cc440184ead736a))


### ✨ Features | 新功能

* 新增 Wot UI X（uni-app x）组件检测与 uni-app x 项目代码提示，版本检测支持 monorepo 子包按文件解析 ([ef23ccf](https://github.com/wot-ui/wot-ui-intellisense/commit/ef23ccf3072c7798d1214539de0ab8ce604c3578))
* 增强组件智能提示——插槽补全与悬停、属性动态绑定区分、组件方法展示、属性值诊断、悬停卡片与详情/在线双链接 ([7de7b18](https://github.com/wot-ui/wot-ui-intellisense/commit/7de7b18ef487e4e97fcd43667c302ffc8e82c3b4))

### [0.0.7](https://github.com/wot-ui/wot-ui-intellisense/compare/v0.0.6...v0.0.7) (2026-04-22)

## 0.0.6

- 修复了一些 bug
- 优化了性能
- 优化了组件提示的显示效果
- 优化了组件属性、事件、自定义样式提示的说明显示效果
- 添加兼容组件库v2版本
- 为避免攻击网站，已移除在线文档的加载方式

### [0.0.5](https://github.com/wot-ui/wot-ui-intellisense/compare/v0.0.4...v0.0.5) (2026-01-07)

### ✏️ Documentation | 文档

* ✏️  README 中添加下载地址与摸鱼 uni 插件库地址 ([4a0cb2f](https://github.com/wot-ui/wot-ui-intellisense/commit/4a0cb2f852b5128dac4e8e0062d30101b6880fe7))

### [0.0.4](https://github.com/wot-ui/wot-ui-intellisense/compare/v0.0.3...v0.0.4) (2026-01-07)

## 0.0.3

- 添加更新新增组件提示支持
- 优化悬停弹框样式
- 优化说明文档的加载方式，先从在线文档读取，读取失败再降级为文件夹下的文件

## 0.0.2

- 修复了一些 bug
- 优化了性能
- 优化了组件提示的显示效果
- 优化了组件属性、事件、自定义样式提示的说明显示效果

## 0.0.1

- 实现了对 Wot UI 组件库的智能提示支持
- 支持 80+ 个 Wot UI 组件的代码补全功能
- 提供组件标签、属性、事件的智能补全
- 短横线式(kebab-case)组件提示
- 实现悬停文档提示功能，显示组件和属性的详细说明
- 支持 Vue 和 HTML 文件中的智能提示



