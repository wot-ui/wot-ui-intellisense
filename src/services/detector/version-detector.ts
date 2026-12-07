/**
 * 包名到 UI 版本的映射
 * 当前代码已经预留了 v3 的位置，未来根据需要添加
 * */
const packageToVersionMap: Record<string, 'v1' | 'v2' | 'vx'> = {
  '@wot-ui/ui': 'v2',
  'wot-design-uni': 'v1',
  '@wot-ui/x': 'vx',
  // 未来 v3 添加：'@wot-design-uni/v3': 'v3',
};

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

export interface WotUIVersionInfo {
  version: 'v1' | 'v2' | 'vx';
  packageVersion: string;
  packageName: string;
}

export class WotUIVersionDetector {
  private static instance: WotUIVersionDetector;
  private cachedInfo: WotUIVersionInfo | null = null;
  /** 按「文件所在目录 → 向上」的解析结果缓存，避免每次切文件都重复走文件系统。 */
  private readonly resolutionCache = new Map<string, WotUIVersionInfo | null>();

  private constructor() {}

  public static getInstance(): WotUIVersionDetector {
    if (!WotUIVersionDetector.instance) {
      WotUIVersionDetector.instance = new WotUIVersionDetector();
    }
    return WotUIVersionDetector.instance;
  }

  /**
   * 单次检测：命中后缓存；未命中返回 v1 兜底（不缓存，后续还可升级到 v2/vx）
   */
  async getVersionInfo(): Promise<WotUIVersionInfo> {
    if (this.cachedInfo) {
      return this.cachedInfo;
    }

    const detected = await this.detectFromPackageJson();
    if (detected) {
      this.cachedInfo = detected;
      return detected;
    }

    return this.getFallbackInfo();
  }

  /**
   * 带重试的检测（用于激活/刷新）：给工作区加载留出时间，避免刚启动就误判。
   * 命中返回结果并缓存；全部失败返回 null（由调用方决定是否兜底）。
   */
  async detectWithRetry(retries = 5, delayMs = 300): Promise<WotUIVersionInfo | null> {
    for (let attempt = 0; attempt < retries; attempt++) {
      const detected = await this.detectFromPackageJson();
      if (detected) {
        this.cachedInfo = detected;
        return detected;
      }
      if (attempt < retries - 1) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    return null;
  }

  getFallbackInfo(): WotUIVersionInfo {
    return {
      version: 'v1',
      packageVersion: 'latest',
      packageName: 'wot-design-uni'
    };
  }

  /**
   * 轻量判定：当前工作区是否出现过任意 Wot UI 依赖引用（不缓存、不重试）。
   * 用于在 ts/js 等广泛激活场景下，快速识别「非 Wot 项目」并跳过昂贵的重试 + 兜底缓存。
   */
  hasAnyWotReference(): boolean {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders) { return false; }

    const packageNames = Object.keys(packageToVersionMap);
    for (const folder of workspaceFolders) {
      // uni_modules 安装方式（uni-app x）
      if (fs.existsSync(path.join(folder.uri.fsPath, 'uni_modules', 'wot-ui-x', 'package.json'))) { return true; }
      if (fs.existsSync(path.join(folder.uri.fsPath, 'src', 'uni_modules', 'wot-ui-x', 'package.json'))) { return true; }

      const packageJsonPath = path.join(folder.uri.fsPath, 'package.json');
      if (!fs.existsSync(packageJsonPath)) { continue; }
      try {
        const raw = fs.readFileSync(packageJsonPath, 'utf-8');
        if (packageNames.some((name) => raw.includes(name))) { return true; }
      } catch {
        // 读取失败按「无引用」处理，交给后续检测
      }
    }
    return false;
  }

  async getCurrentVersion(): Promise<'v1' | 'v2' | 'vx'> {
    const info = await this.getVersionInfo();
    return info.version;
  }

  /**
   * 按「当前文件 → 向上」做 Node 式解析（就近 node_modules 真实版本 > 就近 package.json 声明），
   * 用于 monorepo：不同子包可以各自解析到自己的 Wot 版本。结果按起始目录缓存。
   */
  resolveVersionForPath(filePath: string): WotUIVersionInfo | null {
    const startDir = filePath ? path.dirname(filePath) : '';
    if (!startDir) {
      return null;
    }
    const cached = this.resolutionCache.get(startDir);
    if (cached !== undefined) {
      return cached;
    }
    const info = this.detectByWalkingUp(startDir);
    this.resolutionCache.set(startDir, info);
    return info;
  }

  /** 清空「按文件向上解析」的缓存（package.json / 工作区变化时调用）。 */
  clearResolutionCache(): void {
    this.resolutionCache.clear();
  }

  private detectByWalkingUp(startDir: string): WotUIVersionInfo | null {
    const workspaceRoots = new Set(
      (vscode.workspace.workspaceFolders ?? []).map((folder) => path.resolve(folder.uri.fsPath))
    );

    let dir = path.resolve(startDir);
    let declaredFallback: WotUIVersionInfo | null = null;

    // 最多向上 64 层，防御异常超深路径
    for (let depth = 0; depth < 64; depth++) {
      // 1) node_modules 中真实安装的版本（hoist 到根也能命中）
      for (const [packageName, version] of Object.entries(packageToVersionMap)) {
        const installedPath = path.join(dir, 'node_modules', packageName, 'package.json');
        if (fs.existsSync(installedPath)) {
          return this.readInstalledInfo(installedPath, packageName, version);
        }
      }

      // 2) uni_modules 安装方式（uni-app x）
      const fromUniModules = this.detectFromUniModules(dir);
      if (fromUniModules) {
        return fromUniModules;
      }

      // 3) 就近 package.json 声明的依赖作为兜底（继续向上，优先 node_modules）
      if (!declaredFallback) {
        declaredFallback = this.readDeclaredInfo(path.join(dir, 'package.json'));
      }

      const parent = path.dirname(dir);
      if (parent === dir || workspaceRoots.has(dir)) {
        break;
      }
      dir = parent;
    }

    return declaredFallback;
  }

  private readInstalledInfo(
    packageJsonPath: string,
    packageName: string,
    version: 'v1' | 'v2' | 'vx'
  ): WotUIVersionInfo {
    try {
      const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));
      return {
        version,
        packageVersion: this.cleanVersion(String(pkg.version ?? 'latest')),
        packageName
      };
    } catch {
      return { version, packageVersion: 'latest', packageName };
    }
  }

  private readDeclaredInfo(packageJsonPath: string): WotUIVersionInfo | null {
    if (!fs.existsSync(packageJsonPath)) {
      return null;
    }
    try {
      const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));
      const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
      for (const [packageName, version] of Object.entries(packageToVersionMap)) {
        const range = allDeps[packageName];
        if (range) {
          return { version, packageVersion: this.cleanVersion(String(range)), packageName };
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  private async detectFromPackageJson(): Promise<WotUIVersionInfo | null> {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders) { return null; }

    for (const folder of workspaceFolders) {
      // 1) uni_modules 安装方式（uni-app x 通过 uni_modules/wot-ui-x 引入，不写进 package.json 依赖）
      const fromUniModules = this.detectFromUniModules(folder.uri.fsPath);
      if (fromUniModules) { return fromUniModules; }

      // 2) package.json 依赖
      const packageJsonPath = path.join(folder.uri.fsPath, 'package.json');
      if (!fs.existsSync(packageJsonPath)) { continue; }

      try {
        const content = fs.readFileSync(packageJsonPath, 'utf-8');
        const packageJson = JSON.parse(content);
        const allDeps = { ...packageJson.dependencies, ...packageJson.devDependencies };

        // 按优先级遍历
        for (const packageName of Object.keys(packageToVersionMap)) {
          const rawVersion = allDeps[packageName];
          if (rawVersion) {
            const version = packageToVersionMap[packageName];
            if (version) {
              return {
                version,
                packageVersion: this.cleanVersion(rawVersion),
                packageName
              };
            }
          }
        }
      } catch (error) {
        console.error('[WotUIVersionDetector] 解析失败:', error);
      }
    }

    return null;
  }

  /**
   * 从 uni_modules 目录检测（uni-app x 常用安装方式）
   */
  private detectFromUniModules(rootPath: string): WotUIVersionInfo | null {
    const candidates = [
      path.join(rootPath, 'uni_modules', 'wot-ui-x', 'package.json'),
      path.join(rootPath, 'src', 'uni_modules', 'wot-ui-x', 'package.json')
    ];

    for (const packageJsonPath of candidates) {
      if (!fs.existsSync(packageJsonPath)) { continue; }

      try {
        const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));
        const packageName = packageJson.name || 'wot-ui-x';
        const version = packageToVersionMap[packageName] || 'vx';
        return {
          version,
          packageVersion: this.cleanVersion(String(packageJson.version || 'latest')),
          packageName
        };
      } catch (error) {
        console.error('[WotUIVersionDetector] 解析 uni_modules 失败:', error);
      }
    }

    return null;
  }

  private cleanVersion(version: string): string {
    return version.replace(/^[v^~>=<]=?\s*/, '');
  }

  clearCache(): void {
    this.cachedInfo = null;
    this.resolutionCache.clear();
  }
}
