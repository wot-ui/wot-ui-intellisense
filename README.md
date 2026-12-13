<p align="center">
    <img alt="logo" src="./public/logo.png" width="200">
</p>
<h1 align="center">Wot UI IntelliSense</h1>

<p align="center">🚀 一个为 Wot UI 组件库提供智能提示的 VS Code 插件，由 Wot UI 团队维护</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=wot-ui.wot-ui-intellisense">🏪 下载地址(vscode marketplace)</a>
  <a href="https://open-vsx.org/extension/wot-ui/wot-ui-intellisense">🌐 下载地址(open-vsx)</a>
  <a href="https://my-uni.wot-ui.cn/">📱 摸鱼插件库</a>
</p>

## ✨ 特性
- 📦 智能提示，自动检测版本（v1 / v2 / X）
- 🎯 为 100+ 个 Wot UI 组件提供智能代码补全
- 🏷️ 支持组件标签、属性、事件、插槽的智能提示与悬停文档
- 💪 支持短横线式(kebab-case)命名方式
- 📖 悬停显示组件 / 属性 / 事件 / 插槽 / 组合式函数的详细说明，并提供「查看详情文档 + 在线文档」双链接
- 🔍 动态属性(`:prop`)与事件(`@event`)绑定补全（输入 `:` 只提示属性、`@` 只提示事件）
- 🛡️ 属性值校验 / 错误诊断（静态属性值不在可选值范围时给出提示）
- 🧩 组件实例方法提示（如 `wd-bar-code` 的 `exportImage`）
- 🪝 支持组合式函数（Hook）补全与悬停，含独立 `.ts` / `.js` 文件
- 🧱 支持 monorepo：按当前文件所属子包解析 Wot UI 版本
- 🌐 支持远程工作区（Remote-SSH / Codespaces / 虚拟工作区）
- 📄 支持 Vue / HTML / uvue 文件，以及 ts/js 中的 Hook 提示

## 📦 安装

### 方法一：VS Code 扩展市场安装（推荐）
1. 在 VS Code 扩展市场中搜索 `wot-ui intellisense`
2. 点击安装

### 方法二：离线安装
1. 下载 `.vsix` 文件
2. 在 VS Code 中按 `Ctrl+Shift+P` 打开命令面板
3. 输入 `Extensions: Install from VSIX...`
4. 选择下载的 `.vsix` 文件进行安装

## 🚀 使用说明

### 组件补全
在 `.vue` 或 `.html` 文件中，输入 `<wd` 即可触发组件补全提示：

```vue
<template>
  <!-- 输入 <wd-button 即可获得组件补全 -->
  <wd-button type="primary">确认</wd-button>
</template>
```
### 属性补全
在组件标签内输入空格后，可获得属性补全提示：

```vue
<template>
  <!-- 输入空格后显示属性补全 -->
  <wd-button 
    type="primary" 
    size="medium" 
    round>
    确认
  </wd-button>
</template>
```
### 事件补全
输入 `@` 符号可获得事件补全提示：

```vue
<template>
  <!-- 输入 @ 显示事件补全 -->
  <wd-button 
    @click="handleClick"
    @focus="handleFocus">
    确认
  </wd-button>
</template>
```
### 动态属性补全
输入 `:` 符号可获得动态属性绑定补全提示：

```vue
<template>
  <!-- 输入 : 显示动态属性补全 -->
  <wd-button 
    :type="buttonType"
    :disabled="isDisabled">
    确认
  </wd-button>
</template>
```
### 插槽补全
在组件标签内输入 `#` 或 `v-slot:` 可获得插槽补全提示：

```vue
<template>
  <!-- 输入 # 显示插槽补全 -->
  <wd-table>
    <template #default>
      ...
    </template>
  </wd-table>
</template>
```
### 属性值诊断
当静态属性值不在文档可选值范围内时，会在编辑器中给出错误/警告提示（可在设置中关闭）：

```vue
<template>
  <!-- type 的可选值是 primary / success / warning / ...，写成 xxx 会提示 -->
  <wd-button type="xxx">确认</wd-button>
</template>
```
## 🎯 支持的功能

### 1. 组件标签补全
- 支持 Wot UI v1 / v2 / X 全部组件标签补全，自动按项目版本匹配
- 支持 monorepo：按当前文件所属子包解析 Wot UI 版本
- 支持远程工作区（Remote-SSH / Codespaces / 虚拟工作区）

### 2. 属性提示
- 静态属性提示（type="primary"）
- 动态属性提示（:type="primary"）
- 布尔属性提示（disabled）

### 3. 事件补全
- 事件绑定补全（@click）
- 动态事件绑定（v-on:click）

### 4. 插槽补全
- 插槽补全（`#slot` / `v-slot:`）

### 5. 组合式函数（Hook）
- 支持 Wot UI 组合式函数补全与悬停
- 支持在独立 `.ts` / `.js` 文件中使用

### 6. 属性值诊断
- 校验 `wd-*` 组件静态属性值是否在文档可选值范围内
- 仅校验静态字面量，动态绑定按设计跳过

### 7. 悬停提示
- 鼠标悬停在组件标签上显示组件说明
- 鼠标悬停在属性上显示属性说明
- 鼠标悬停在事件上显示事件说明
- 鼠标悬停在插槽 / 组合式函数上显示对应说明
- 所有悬浮卡片均提供「查看详情文档 + 在线文档」双链接

### 8. 组件方法
- 悬停展示组件实例方法（如 `wd-bar-code` 的 `exportImage`）

## 🔌 数据来源（Open Wot 联动）

插件默认携带内置文档即可开箱使用；若本机安装了 [Open Wot CLI](https://github.com/wot-ui/open-wot)（`@wot-ui/cli`），可改用其数据（优先取与项目 wot-ui 版本对应的文档、示例、CSS 变量；该版本无数据时用 CLI 最新版本，仍不可用则回退内置最新文档）。

- **启动策略**：先用内置数据就绪（不阻塞），随后在后台检测 CLI；检测到会在项目内询问一次是否启用，选择结果按项目记忆。
- **优先级**：已启用的 CLI 数据（对应版本优先，否则最新）→ 内置数据。
- **受限模式**：工作区未受信任（受限模式）时自动禁用 CLI、仅用内置数据，避免执行工作区内可能被篡改的 `wot` 可执行文件。
- **可随时切换**：命令面板执行 `Wot UI: 切换数据源`，或在设置中调整 `wot-ui-intellisense.dataSource.mode`（`auto` / `cli` / `builtin`）。
- **可随时重置**：命令面板执行 `Wot UI: 重置缓存与提示状态`，会清空数据源授权/“已提醒”记录与组件缓存，并重新检测（可用来重新触发授权或升级提示）。
- **状态栏**：实时显示当前组件线与版本，并标注数据源（`· CLI` / `· 内置`）；未识别依赖时显示回退版本（v1 内置）。
- **更新提醒**：已安装 CLI 且检测到新版本时，会提示更新（每天最多检查一次）。
- **安装建议**：未安装 CLI 的 v2/vx 项目会提示安装 Open Wot，可点「不再提示」永久关闭（v1 项目不提示）。

## 🛠️ 注意

- 该插件仅支持 Wot UI 组件库的智能提示，不支持其他组件库。
- 该插件支持 Vue / HTML / uvue 文件，以及 `.ts` / `.js` 文件中的组合式函数提示。
- 该插件兼容 Wot UI 组件库的 v1、v2 和 X（uni-app x）版本。
- v1（wot-design-uni）已稳定、基本不再维护，插件对其恒用内置文档。
- 该插件支持 monorepo 与远程工作区。
- 若该插件无法正常检测出组件库版本，建议先关闭项目，再重新打开，插件会自动检测并匹配对应版本。

## ⚙️ 配置

插件开箱即用，同时提供以下配置项：

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `wot-ui-intellisense.enable` | boolean | `true` | 启用 Wot UI 组件补全与悬停提示 |
| `wot-ui-intellisense.diagnostics.enable` | boolean | `true` | 校验 `wd-*` 组件属性值是否在文档可选值范围内（仅静态字面量） |
| `wot-ui-intellisense.diagnostics.unknownAttributes` | boolean | `true` | 对 `wd-*` 组件上未知的属性给出提示并给出拼写纠错建议 |
| `wot-ui-intellisense.diagnostics.unknownComponents` | boolean | `true` | 对数据中不存在的 `wd-*` 组件标签给出未知组件提示 |
| `wot-ui-intellisense.dataSource.mode` | string | `auto` | 组件数据来源：`auto`（自动，推荐）/ `cli`（Open Wot CLI）/ `builtin`（仅内置） |
| `wot-ui-intellisense.updateCheck.enable` | boolean | `true` | 检测到已安装 Open Wot CLI 时检查新版本并提示更新 |
| `wot-ui-intellisense.suggestCliInstall.enable` | boolean | `true` | 未安装 CLI 时在 v2/vx 项目中提示安装建议（可「不再提示」关闭） |

## 📝 更新日志

详细更新日志请查看 [CHANGELOG.md](./CHANGELOG.md)。

## 📞 支持

- 如果你遇到问题，请提交 [Issue](https://github.com/wot-ui/wot-ui-intellisense/issues)

## 📄 许可证

本项目基于 [MIT](https://zh.wikipedia.org/wiki/MIT%E8%A8%B1%E5%8F%AF%E8%AD%89) 协议
