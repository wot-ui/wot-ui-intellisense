import * as vscode from 'vscode';
import { ComponentCacheManager } from '../services/cache/cache-manager';
import { WotUIVersionDetector } from '../services/detector/version-detector';
import { HookHoverProvider } from './hook-hover-provider';
import { HoverBuilder } from '../utils/hover-builder';
import { displayVersion } from '../utils/version-label';
import { getAttributeInfoAtPosition, camelToKebab } from '../utils/new_index';
import { getDocumentationUrl } from '../config/doc-config';
import { ExtensionState } from '../services/state';
import { ComponentData, ExternalClassData, EventData, HookNamedSchema, HookOptionData, PropData, SlotData } from '../types/component';

export class WotUIProvider implements vscode.CompletionItemProvider, vscode.HoverProvider {
    private cacheManager: ComponentCacheManager;
    private extensionUri: vscode.Uri;
    private versionDetector: WotUIVersionDetector;
    private hookHoverProvider: HookHoverProvider;

    constructor(context: vscode.ExtensionContext) {
        this.cacheManager = ComponentCacheManager.getInstance(context);
        this.extensionUri = context.extensionUri;
        this.versionDetector = WotUIVersionDetector.getInstance();
        this.hookHoverProvider = new HookHoverProvider(context);
    }

    async provideHover(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<vscode.Hover | null> {
        const state = ExtensionState.getInstance();
        if (!state.isEnabled()) {
            return null;
        }
        if (state.isDetecting()) {
            const attrInfo = getAttributeInfoAtPosition(document, position);
            if (attrInfo?.tagName?.startsWith('wd-')) {
                return new vscode.Hover(new vscode.MarkdownString('⏳ 正在检测 Wot UI 版本…'));
            }
            return null;
        }
        try {
            await this.hookHoverProvider.analyzeHookVariables(document);

            // Hook 方法调用 (toast.show)
            const hookMethodCall = this.hookHoverProvider.detectHookMethodCall(document, position);
            if (hookMethodCall) {
                return await this.hookHoverProvider.createHookMethodHover(
                    hookMethodCall.hookName,
                    hookMethodCall.methodName
                );
            }

            // 解构出来的成员 (start, current)
            const destructuredMember = this.hookHoverProvider.detectDestructuredMember(document, position);
            if (destructuredMember) {
                return await this.hookHoverProvider.createHookMemberHover(
                    destructuredMember.hookName,
                    destructuredMember.memberName,
                    destructuredMember.memberType
                );
            }

            // Hook 变量本身 (toast)
            const hookVariable = this.hookHoverProvider.detectHookVariable(document, position);
            if (hookVariable) {
                return await this.hookHoverProvider.createHookHover(hookVariable.hookName);
            }

            // Hook 导入语句 (useToast)
            const hookImport = this.hookHoverProvider.detectHookImport(document, position);
            if (hookImport) {
                return await this.hookHoverProvider.createHookHover(hookImport.hookName);
            }

            // 独立 ts/js 文件只处理 Hook，不解析组件标签
            if (!this.isComponentDocument(document)) {
                return null;
            }

            // 组件悬停
            return await this.provideComponentHover(document, position);

        } catch (error) {
            console.error('[WotUIProvider] 悬停错误:', error);
            return null;
        }
    }

    private async provideComponentHover(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover | null> {
        try {
            const version = ExtensionState.getInstance().getActiveVersion()
                ?? await this.versionDetector.getCurrentVersion();

            // 插槽 hover：光标位于 #slot / v-slot:slot 上时优先展示插槽文档
            const slotHover = this.provideSlotHover(document, position, version);
            if (slotHover) {
                return slotHover;
            }

            const attrInfo = getAttributeInfoAtPosition(document, position);
            if (!attrInfo || !attrInfo.tagName || !attrInfo.tagName.startsWith('wd-')) {
                return null;
            }

            const componentName = attrInfo.tagName.replace(/^wd-/, '');
            const componentData = this.cacheManager.getComponentData(version, componentName);

            if (!componentData) {return null;}

            return this.createComponentHoverContent(componentData, attrInfo, componentName, version);

        } catch (error) {
            console.error('[WotUIProvider] 组件悬停错误:', error);
            return null;
        }
    }

    private createComponentHoverContent(componentData: any, attrInfo: any, componentName: string, version: string): vscode.Hover | null {
        const isTagHover = !attrInfo.attrName || attrInfo.attrName === attrInfo.tagName;

        if (isTagHover) {
            const builder = new HoverBuilder(componentName, version, this.extensionUri);
            const versionLabel = displayVersion(version);
            const propCount = componentData.props?.length ?? 0;
            const eventCount = componentData.events?.length ?? 0;
            const slotCount = componentData.slots?.length ?? 0;
            const methodCount = componentData.methods?.length ?? 0;
            const docFile = componentData.docFile || componentName;

            builder.append(`![Wot UI](public/logo-20.png) **WOT UI** · \`${versionLabel}\` · 组件\n\n`);
            builder.append(`### $(symbol-class) wd-${componentName}\n\n`);
            builder.append(`${componentData.documentation || '暂无文档'}\n\n`);
            let stats = `$(symbol-property) 属性 **${propCount}**　` +
                `$(symbol-event) 事件 **${eventCount}**　` +
                `$(symbol-structure) 插槽 **${slotCount}**`;
            if (methodCount) {
                stats += `　$(symbol-method) 方法 **${methodCount}**`;
            }
            builder.append(`${stats}\n\n`);
            if (methodCount) {
                builder.append(`**方法**\n\n`);
                for (const method of componentData.methods) {
                    builder.append(`- \`${method.name}\`${method.description ? ` — ${method.description}` : ''}\n`);
                }
                builder.append(`\n`);
            }
            if (componentData.demos?.length) {
                builder.addCommandLink(
                    `＋ 插入示例（${componentData.demos.length}）`,
                    'wot-ui-intellisense.insertDemo',
                    [componentName]
                );
            }
            builder.addDocLinks(docFile, getDocumentationUrl(componentName, version));
            return builder.build();
        }

        const attrName = attrInfo.attrName;

        if (attrInfo.isEvent) {
            const event = componentData.events?.find((e: any) =>
                e.name === attrName || camelToKebab(e.name) === attrName
            );
            if (event) {
                return this.buildEventDocumentation(componentName, version, event, componentData.docFile || componentName).build();
            }
        } else {
            let prop = componentData.props?.find((p: any) =>
                p.name === attrName || camelToKebab(p.name) === attrName
            );

            if (!prop && componentData.externalClasses) {
                prop = componentData.externalClasses.find((ec: any) =>
                    ec.name === attrName || camelToKebab(ec.name) === attrName
                );
                if (prop) {
                    return this.buildExternalClassDocumentation(componentName, version, prop, componentData.docFile || componentName).build();
                }
            }

            if (prop) {
                return this.buildPropDocumentation(componentName, version, componentData, prop).build();
            }
        }

        return null;
    }

    private findDataStructure(componentData: any, propName: string): { name: string; fields: any[] } | null {
        if (!componentData.dataStructures || componentData.dataStructures.length === 0) {
            return null;
        }

        let singular = propName;
        if (propName.endsWith('s')) {
            singular = propName.slice(0, -1);
        }

        const structureName = singular.charAt(0).toUpperCase() + singular.slice(1) + ' 数据结构';
        const found = componentData.dataStructures.find((ds: any) => ds.name === structureName);
        return found || null;
    }

    // ======================== 补全功能 ========================

    async provideCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<vscode.CompletionItem[]> {
        const state = ExtensionState.getInstance();
        if (!state.isEnabled() || state.isDetecting()) {
            return [];
        }
        await this.hookHoverProvider.analyzeHookVariables(document);

        const hookCompletionItems = await this.provideHookOptionCompletionItems(document, position);
        if (hookCompletionItems.length > 0) {
            return hookCompletionItems;
        }

        // 独立 ts/js 文件只处理 Hook，避免把 < / : / @ / # 误判为组件语法
        if (!this.isComponentDocument(document)) {
            return [];
        }

        const linePrefix = document.lineAt(position).text.substring(0, position.character);
        const version = state.getActiveVersion() ?? await this.versionDetector.getCurrentVersion();

        const tagMatch = linePrefix.match(/<([a-zA-Z0-9-]*)$/);
        if (tagMatch) {
            return this.provideTagCompletionItems(tagMatch[1] || "", version);
        }

        const slotItems = this.provideSlotCompletionItems(document, position, version, linePrefix);
        if (slotItems.length > 0) {
            return slotItems;
        }

        const currentTagName = this.getCurrentTagName(document, position);
        if (currentTagName && currentTagName.startsWith('wd-') && this.isAtAttributeInsertPosition(document, position)) {
            const componentName = currentTagName.replace(/^wd-/, '');
            const componentData = this.cacheManager.getComponentData(version, componentName);
            if (componentData) {
                const directive = this.detectAttributeDirective(linePrefix);
                if (directive) {
                    return this.provideAttributeCompletionItems(componentData, componentName, version, {
                        mode: directive.mode,
                        replaceRange: new vscode.Range(
                            new vscode.Position(position.line, directive.startChar),
                            position
                        ),
                    });
                }
                return this.provideAttributeCompletionItems(componentData, componentName, version);
            }
        }

        return [];
    }

    private async provideHookOptionCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<vscode.CompletionItem[]> {
        const context = await this.getHookObjectContext(document, position);
        if (!context) {
            return [];
        }

        return this.createHookSchemaCompletionItems(context.schema, context.methodName);
    }

    private provideTagCompletionItems(filter: string, version: string): vscode.CompletionItem[] {
        const items: vscode.CompletionItem[] = [];
        const components = this.cacheManager.getCachedComponents(version);

        for (const comp of components) {
            // Hook（use-*）不是标签，不能混入标签补全
            if (comp.startsWith('use-')) {continue;}
            const tagName = `wd-${comp}`;
            if (!filter || tagName.includes(filter)) {
                const item = new vscode.CompletionItem(tagName, vscode.CompletionItemKind.Class);
                item.insertText = new vscode.SnippetString(`${tagName} $0></${tagName}>`);
                const builder = new HoverBuilder(comp, version, this.extensionUri);
                builder.addComponentTitle('组件');
                const componentData = this.cacheManager.getComponentData(version, comp);
                builder.addText(componentData?.documentation || '暂无文档');
                builder.addDocumentationLink(getDocumentationUrl(comp, version));
                item.documentation = builder.getMarkdown();
                item.documentation.isTrusted = true;
                this.applySuggestionMetadata(item, tagName, version);
                items.push(item);
            }
        }

        return items;
    }

    private provideAttributeCompletionItems(
        componentData: any,
        componentName: string,
        version: string,
        options?: { mode?: 'normal' | 'dynamic' | 'event'; replaceRange?: vscode.Range }
    ): vscode.CompletionItem[] {
        const items: vscode.CompletionItem[] = [];
        const mode = options?.mode ?? 'normal';
        const replaceRange = options?.replaceRange;
        const includeProps = mode !== 'event';
        const includeEvents = mode !== 'dynamic';
        const includeExternal = mode === 'normal';

        if (includeProps) {
            for (const prop of componentData.props || []) {
                const kebabName = camelToKebab(prop.name);
                const item = new vscode.CompletionItem(kebabName, vscode.CompletionItemKind.Property);
                item.documentation = this.buildPropDocumentation(componentName, version, componentData, prop).getMarkdown();

                if (mode === 'dynamic') {
                    // 动态绑定：插入 :prop="expr"，与普通属性补全区分
                    item.insertText = new vscode.SnippetString(`:${kebabName}="$1"`);
                } else if (prop.values?.length) {
                    item.insertText = new vscode.SnippetString(`${kebabName}="\${1|${prop.values.join(',')}|}"`);
                } else if (prop.type === 'boolean') {
                    item.insertText = new vscode.SnippetString(`${kebabName}="\${1|true,false|}"`);
                } else {
                    item.insertText = new vscode.SnippetString(`${kebabName}="$1"`);
                }
                this.applySuggestionMetadata(item, kebabName, version);
                if (replaceRange) { item.range = replaceRange; }
                items.push(item);
            }
        }

        if (includeEvents) {
            for (const event of componentData.events || []) {
                const kebabName = camelToKebab(event.name);
                const item = new vscode.CompletionItem(`@${kebabName}`, vscode.CompletionItemKind.Event);
                item.documentation = this.buildEventDocumentation(componentName, version, event, componentData.docFile || componentName).getMarkdown();
                item.insertText = new vscode.SnippetString(`@${kebabName}="$1"`);
                this.applySuggestionMetadata(item, `@${kebabName}`, version);
                if (replaceRange) { item.range = replaceRange; }
                items.push(item);
            }
        }

        if (includeExternal) {
            for (const externalClass of componentData.externalClasses || []) {
                const kebabName = camelToKebab(externalClass.name);
                const item = new vscode.CompletionItem(kebabName, vscode.CompletionItemKind.Property);
                item.documentation = this.buildExternalClassDocumentation(componentName, version, externalClass, componentData.docFile || componentName).getMarkdown();
                item.insertText = new vscode.SnippetString(`${kebabName}="$1"`);
                this.applySuggestionMetadata(item, kebabName, version);
                if (replaceRange) { item.range = replaceRange; }
                items.push(item);
            }
        }

        return items;
    }

    private async getHookObjectContext(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<{ hookName: string; methodName: string; schema: HookNamedSchema } | null> {
        const textBeforeCursor = document.getText(new vscode.Range(new vscode.Position(0, 0), position));
        const objectStartIndex = this.findCurrentObjectStart(textBeforeCursor);
        if (objectStartIndex === -1) {
            return null;
        }

        const prefix = textBeforeCursor.slice(0, objectStartIndex);
        const callMatch = prefix.match(/(\w+)\.(\w+)\s*\(\s*$/);
        if (!callMatch) {
            return null;
        }

        const variableName = callMatch[1];
        const methodName = callMatch[2];
        const hookVariable = this.hookHoverProvider.detectHookVariable(
            document,
            document.positionAt(prefix.lastIndexOf(variableName))
        );

        const hookName = hookVariable?.hookName;
        if (!hookName) {
            return null;
        }

        const version = await this.versionDetector.getCurrentVersion();
        const hookData = this.getHookComponentData(version, hookName);
        const method = hookData?.hookInfo?.methods?.find((item: any) => item.name === methodName);
        const schemaRef = method?.params?.find((param: any) => param.schemaRef)?.schemaRef;
        const schema = schemaRef ? hookData?.hookInfo?.parameterSchemas?.[schemaRef] : undefined;

        if (!schema) {
            return null;
        }

        return { hookName, methodName, schema };
    }

    private getHookComponentData(version: string, hookName: string): ComponentData | null {
        return this.cacheManager.getComponentData(version, hookName)
            || this.cacheManager.getComponentData(version, this.toKebabName(hookName));
    }

    /**
     * Apply shared metadata for completion items that should stay pinned and retrigger suggestions.
     */
    private applySuggestionMetadata(
        item: vscode.CompletionItem,
        label: string,
        version: string
    ): void {
        item.label = {
            label,
            description: `Wot UI IntelliSense ${displayVersion(version)}`,
        };
        item.sortText = '0';
        item.preselect = true;
        item.kind = vscode.CompletionItemKind.Snippet;
        item.command = {
            command: 'editor.action.triggerSuggest',
            title: '',
        };
    }

    /**
     * Build shared property documentation for hover and completion.
     */
    private buildPropDocumentation(
        componentName: string,
        version: string,
        componentData: ComponentData,
        prop: PropData
    ): HoverBuilder {
        const builder = new HoverBuilder(componentName, version, this.extensionUri);
        builder.addComponentTitle('属性');
        // builder.addTypeTitle('属性');
        builder.addText(`### ${prop.name}`);
        builder.addText(prop.description || '');
        builder.addPropType(prop.type);
        if (prop.values?.length) {
            builder.addValues(prop.values);
        }
        if (prop.default) {
            builder.addDefaultValue(prop.default);
        }
        if (prop.version) {
            builder.addText(`**版本**: **${prop.version}**`);
        }

        const dataStructure = this.findDataStructure(componentData, prop.name);
        if (dataStructure) {
            builder.addDataStructure(dataStructure);
        }

        builder.addDocLinks(componentData.docFile || componentName, getDocumentationUrl(componentName, version));
        return builder;
    }

    /**
     * Build shared event documentation for hover and completion.
     */
    private buildEventDocumentation(
        componentName: string,
        version: string,
        event: EventData,
        docFile?: string
    ): HoverBuilder {
        const builder = new HoverBuilder(componentName, version, this.extensionUri);
        builder.addComponentTitle('事件');
        // builder.addTypeTitle('事件');
        builder.addText(`### ${event.name}`);
        builder.addText(event.description || '');
        if (event.parameters) {
            builder.addText(`**参数**: **${event.parameters}**`);
        }
        if (event.version) {
            builder.addText(`**版本**: **${event.version}**`);
        }
        builder.addDocLinks(docFile || componentName, getDocumentationUrl(componentName, version));
        return builder;
    }

    /**
     * Build shared external class documentation for hover and completion.
     */
    private buildExternalClassDocumentation(
        componentName: string,
        version: string,
        externalClass: ExternalClassData,
        docFile?: string
    ): HoverBuilder {
        const builder = new HoverBuilder(componentName, version, this.extensionUri);
        builder.addComponentTitle('外部样式类');
        // builder.addTypeTitle('外部样式类');
        builder.addText(`### ${externalClass.name}`);
        builder.addText(externalClass.description || '');
        if (externalClass.version) {
            builder.addText(`**版本**: **${externalClass.version}**`);
        }
        builder.addDocLinks(docFile || componentName, getDocumentationUrl(componentName, version));
        return builder;
    }

    private findCurrentObjectStart(textBeforeCursor: string): number {
        let depth = 0;

        for (let index = textBeforeCursor.length - 1; index >= 0; index--) {
            const char = textBeforeCursor[index];

            if (char === '}') {
                depth++;
                continue;
            }

            if (char === '{') {
                if (depth === 0) {
                    return index;
                }

                depth--;
            }
        }

        return -1;
    }

    private createHookSchemaCompletionItems(schema: HookNamedSchema, methodName: string): vscode.CompletionItem[] {
        return schema.fields.map((field) => {
            const item = new vscode.CompletionItem(field.name, vscode.CompletionItemKind.Property);
            item.detail = `${schema.name} field for ${methodName}`;

            const markdown = new vscode.MarkdownString();
            markdown.appendMarkdown(`${field.description || 'No description'}\n\n`);
            markdown.appendMarkdown(`**Type**: ${field.type}\n\n`);
            if (field.defaultValue) {
                markdown.appendMarkdown(`**Default**: ${field.defaultValue}\n\n`);
            }
            if (field.values?.length) {
                markdown.appendMarkdown(`**Values**: ${field.values.join(', ')}\n\n`);
            }
            item.documentation = markdown;
            item.insertText = this.createHookFieldSnippet(field);
            return item;
        });
    }

    private createHookFieldSnippet(field: HookOptionData): vscode.SnippetString {
        if (field.values?.length) {
            return new vscode.SnippetString(`${field.name}: \${1|${field.values.join(',')}|}`);
        }

        if (field.type.includes('boolean')) {
            return new vscode.SnippetString(`${field.name}: \${1|true,false|}`);
        }

        if (field.type.includes('number')) {
            return new vscode.SnippetString(`${field.name}: $1`);
        }

        return new vscode.SnippetString(`${field.name}: '$1'`);
    }

    private toKebabName(name: string): string {
        return name.replace(/([A-Z])/g, '-$1').toLowerCase().replace(/^-/, '');
    }

    private getCurrentTagName(document: vscode.TextDocument, position: vscode.Position): string | null {
        const textBeforeCursor = document.getText(new vscode.Range(new vscode.Position(0, 0), position));

        let tagStartIndex = -1;
        for (let i = textBeforeCursor.length - 1; i >= 0; i--) {
            if (textBeforeCursor[i] === '<') {
                tagStartIndex = i;
                break;
            }
            if (textBeforeCursor[i] === '>') {break;}
        }

        if (tagStartIndex !== -1) {
            const tagContent = textBeforeCursor.substring(tagStartIndex + 1);
            const tagNameMatch = tagContent.match(/^([a-zA-Z0-9-]+)/);
            if (tagNameMatch) {return tagNameMatch[1];}
        }

        return null;
    }

    /**
     * 判断光标是否处于「可以插入新属性」的位置：
     * - 必须在未闭合的标签内；
     * - 不能在属性值引号内（否则会把属性名补全塞进值里）；
     * - 不能紧跟在 `=` 或已闭合的引号后面（此时不是属性名位置）。
     * 用于收敛空格 / 引号等位置的误触发。
     */
    private isAtAttributeInsertPosition(
        document: vscode.TextDocument,
        position: vscode.Position
    ): boolean {
        const textBeforeCursor = document.getText(
            new vscode.Range(new vscode.Position(0, 0), position)
        );

        const lastLt = textBeforeCursor.lastIndexOf('<');
        const lastGt = textBeforeCursor.lastIndexOf('>');
        if (lastLt === -1 || lastGt > lastLt) {
            return false;
        }

        const segment = textBeforeCursor.slice(lastLt + 1);
        const doubleQuotes = (segment.match(/"/g) || []).length;
        const singleQuotes = (segment.match(/'/g) || []).length;
        if (doubleQuotes % 2 === 1 || singleQuotes % 2 === 1) {
            return false;
        }

        const prev = textBeforeCursor.length > 0
            ? textBeforeCursor[textBeforeCursor.length - 1]
            : '';
        if (prev === '=' || prev === '"' || prev === "'") {
            return false;
        }

        return true;
    }

    /** 仅 vue/html/uvue 视为组件文档；ts/js 只处理 Hook，避免组件语法误触发。 */
    private isComponentDocument(document: vscode.TextDocument): boolean {
        const languageId = document.languageId;
        return languageId === 'vue' || languageId === 'html' || languageId === 'uvue';
    }

    // ======================== 插槽支持 ========================

    /**
     * 识别当前是否处于属性指令上下文（:prop / v-bind: / @event / v-on:）。
     * 返回模式、已输入前缀与指令起始列，便于补全时精确替换 `:` / `@`。
     */
    private detectAttributeDirective(
        linePrefix: string
    ): { mode: 'event' | 'dynamic'; partial: string; startChar: number } | null {
        const match = linePrefix.match(/(?:^|\s)(@|v-on:|:|v-bind:)([A-Za-z0-9_-]*)$/);
        if (!match) {
            return null;
        }
        const token = match[1];
        const partial = match[2];
        const mode: 'event' | 'dynamic' =
            token === '@' || token === 'v-on:' ? 'event' : 'dynamic';
        const startChar = linePrefix.length - partial.length - token.length;
        return { mode, partial, startChar };
    }

    /**
     * 插槽补全：在 `#` 或 `v-slot:` 后给出当前组件的插槽名。
     * 组件归属：若正在编辑的标签本身是 wd-*，则归它；否则取最近未闭合的 wd-* 祖先。
     */
    private provideSlotCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        version: string,
        linePrefix: string
    ): vscode.CompletionItem[] {
        const isVSlot = /v-slot:[A-Za-z0-9_-]*$/.test(linePrefix);
        const isHashSlot = /(?:^|\s)#[A-Za-z0-9_-]*$/.test(linePrefix);
        if (!isVSlot && !isHashSlot) {
            return [];
        }

        const ownerTag = this.resolveSlotOwner(document, position);
        if (!ownerTag) {
            return [];
        }
        const componentName = ownerTag.replace(/^wd-/, '');
        const componentData = this.cacheManager.getComponentData(version, componentName);
        const slots = componentData?.slots;
        if (!componentData || !slots || slots.length === 0) {
            return [];
        }

        return slots.map((slot) => {
            const item = new vscode.CompletionItem(slot.name, vscode.CompletionItemKind.Field);
            item.label = {
                label: slot.name,
                description: `Wot UI IntelliSense ${displayVersion(version)}`,
            };
            item.documentation = this.buildSlotDocumentation(
                componentName,
                version,
                componentData,
                slot
            ).getMarkdown();
            item.insertText = slot.name;
            item.sortText = '0';
            return item;
        });
    }

    /** 插槽悬停：光标位于 #slot / v-slot:slot 的插槽名上时展示文档。 */
    private provideSlotHover(
        document: vscode.TextDocument,
        position: vscode.Position,
        version: string
    ): vscode.Hover | null {
        const wordRange = document.getWordRangeAtPosition(position, /[A-Za-z0-9_-]+/);
        if (!wordRange) {
            return null;
        }
        const lineText = document.lineAt(wordRange.start.line).text;
        const before = lineText.slice(0, wordRange.start.character);
        if (!/(?:#|v-slot:)$/.test(before)) {
            return null;
        }
        const slotName = document.getText(wordRange);
        const ownerTag = this.resolveSlotOwner(document, position);
        if (!ownerTag) {
            return null;
        }
        const componentName = ownerTag.replace(/^wd-/, '');
        const componentData = this.cacheManager.getComponentData(version, componentName);
        const slot = componentData?.slots?.find((s) => s.name === slotName);
        if (!componentData || !slot) {
            return null;
        }
        return this.buildSlotDocumentation(componentName, version, componentData, slot).build();
    }

    /** 构建插槽卡片（与属性/事件卡片统一样式 + 详情/在线双链接）。 */
    private buildSlotDocumentation(
        componentName: string,
        version: string,
        componentData: ComponentData,
        slot: SlotData
    ): HoverBuilder {
        const builder = new HoverBuilder(componentName, version, this.extensionUri);
        builder.addComponentTitle('插槽');
        builder.addText(`### ${slot.name}`);
        builder.addText(slot.description || '');
        if (slot.version) {
            builder.addText(`**版本**: **${slot.version}**`);
        }
        builder.addDocLinks(componentData.docFile || componentName, getDocumentationUrl(componentName, version));
        return builder;
    }

    /** 解析插槽所属组件标签（返回形如 wd-card）。 */
    private resolveSlotOwner(
        document: vscode.TextDocument,
        position: vscode.Position
    ): string | null {
        const currentTag = this.getCurrentTagName(document, position);
        if (currentTag && currentTag.startsWith('wd-')) {
            return currentTag;
        }
        return this.findEnclosingWotComponent(document, position);
    }

    /** 扫描光标之前的标签栈，返回最近一个仍未闭合的 wd-* 组件标签名。 */
    private findEnclosingWotComponent(
        document: vscode.TextDocument,
        position: vscode.Position
    ): string | null {
        const text = document.getText(new vscode.Range(new vscode.Position(0, 0), position));
        const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/g;
        const stack: string[] = [];
        let match: RegExpExecArray | null;
        while ((match = tagRe.exec(text)) !== null) {
            const full = match[0];
            const name = match[1].toLowerCase();
            if (full.startsWith('</')) {
                const idx = stack.lastIndexOf(name);
                if (idx !== -1) {
                    stack.length = idx;
                }
            } else if (!/\/\s*>$/.test(full)) {
                stack.push(name);
            }
        }
        for (let i = stack.length - 1; i >= 0; i--) {
            if (stack[i].startsWith('wd-')) {
                return stack[i];
            }
        }
        return null;
    }
}
