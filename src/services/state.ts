/**
 * 扩展运行时状态（内存级）。
 * 目前只保存“是否启用”，供各 Provider 快速判断，避免每次都读配置。
 */
import type { VersionSnapshot } from './version-snapshot';

export class ExtensionState {
  private static instance: ExtensionState;
  private enabled = true;
  private detecting = false;
  private activeVersion: 'v1' | 'v2' | 'vx' | null = null;
  private versionSnapshot: VersionSnapshot | null = null;

  private constructor() {}

  public static getInstance(): ExtensionState {
    if (!ExtensionState.instance) {
      ExtensionState.instance = new ExtensionState();
    }
    return ExtensionState.instance;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isDetecting(): boolean {
    return this.detecting;
  }

  public setDetecting(detecting: boolean): void {
    this.detecting = detecting;
  }

  public getActiveVersion(): 'v1' | 'v2' | 'vx' | null {
    return this.activeVersion;
  }

  public setActiveVersion(version: 'v1' | 'v2' | 'vx' | null): void {
    this.activeVersion = version;
  }

  public getVersionSnapshot(): VersionSnapshot | null {
    return this.versionSnapshot;
  }

  public setVersionSnapshot(snapshot: VersionSnapshot | null): void {
    this.versionSnapshot = snapshot;
  }
}
