// 从 cache-manager.ts 移出，单独管理类型
export interface ComponentData {
  name: string;
  version: string;
  packageVersion?: string;
  props?: PropData[];
  events?: EventData[];
  slots?: SlotData[];
  /** 组件实例方法（如 wd-bar-code 的 exportImage），结构与 Hook 方法一致。 */
  methods?: HookMethodData[];
  externalClasses?: ExternalClassData[];
  dataStructures?: DataStructure[];
  /** CSS 变量（来自 open-wot 数据；内置文档暂无）。 */
  cssVars?: CssVarData[];
  /** 示例代码（来自 open-wot 数据；内置文档暂无）。 */
  demos?: DemoData[];
  documentation: string;
  /** 对应文档文件名（不含扩展名）。子组件共用父文档时指向父文档。 */
  docFile?: string;
  lastUpdated: number;
  hookInfo?: HookInfo;
}

export interface PropData {
  name: string;
  type: string;
  values?: string[];
  description: string;
  default?: string;
  version?: string;
}

export interface EventData {
  name: string;
  description: string;
  parameters?: string;
  version?: string;
}

export interface SlotData {
  name: string;
  description: string;
  version?: string;
}

export interface ExternalClassData {
  name: string;
  description: string;
  version?: string;
}

export interface DataStructure {
  name: string;
  fields: Array<{
    name: string;
    type: string;
    description: string;
    version?: string;
  }>;
}

export interface CssVarData {
  name: string;
  defaultValue?: string;
  description: string;
  token?: string;
}

export interface DemoData {
  name: string;
  title: string;
  description: string;
  code: string;
}

export interface HookInfo {
  options: HookOptionData[];
  methods: HookMethodData[];
  parameterSchemas?: Record<string, HookNamedSchema>;
  examples?: HookMethodExample[];
}

export interface HookOptionData {
  name: string;
  description: string;
  type: string;
  values?: string[];
  defaultValue: string;
  version: string;
}

export interface HookMethodParam {
  name?: string;
  raw: string;
  schemaRef?: string;
}

export interface HookMethodData {
  name: string;
  description: string;
  parameters: string;
  returnType: string;
  version: string;
  params?: HookMethodParam[];
}

export interface HookNamedSchema {
  name: string;
  sourceHeading: string;
  fields: HookOptionData[];
}

export interface HookMethodExample {
  methodName: string;
  code: string;
  usedOptionFields?: string[];
}
