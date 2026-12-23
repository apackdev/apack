// Reactive access to host, pack and feature preferences through the window settings runtime.
import { getCurrentScope, onScopeDispose, readonly, ref, type Ref } from 'vue';
import { boundFeHost } from '../runtime/fe-host.ts';
import { plainData } from './plain-data.ts';
import type { AppSettings, SettingUpdate, SettingsTarget, SettingsWriteCondition, SettingsWriteResult } from '../types/index.ts';
export type { SettingsTarget, SettingUpdate } from '../types/index.ts';
import type { FeatureRef } from '../ids/index.ts';

/** Whether the last change reached the store, and why it didn't */
export interface SettingsSaveStatus {
  status: 'idle' | 'saving' | 'saved' | 'refused';
  problems: readonly string[];
}

/** The renderer binds one settings port per window, independently of the Settings view. */
export interface SettingsPort {
  get<T = unknown>(target: SettingsTarget): T | undefined;
  status(): 'loading' | 'ready' | 'replacing' | 'disconnected';
  /** Calls `listener` whenever any of the above may have changed; returns the unsubscribe */
  subscribe(listener: () => void): () => void;
  /** Sets a relative path within an explicit owner. */
  update(target: SettingsTarget, path: readonly string[], value: unknown, condition?: SettingsWriteCondition): Promise<SettingsWriteResult>;
  /** Forgets what was chosen, so the defaults apply again: in the whole owner, or in the one setting at `path` */
  reset(target: SettingsTarget, path?: readonly string[]): Promise<SettingsWriteResult>;
}

const port = (): SettingsPort => boundFeHost().settings;

function updateSettings(
  writer: Pick<SettingsPort, 'update'>,
  target: SettingsTarget,
  path: readonly string[],
  value: unknown,
  condition?: SettingsWriteCondition,
): Promise<SettingsWriteResult> {
  try {
    return writer.update(target, path, plainData(value), plainData(condition));
  } catch (error) {
    return Promise.resolve({ status: 'refused', problems: [String(error)] });
  }
}

/** A ref that follows the settings until the calling scope is disposed; throws outside one, as `useShell` does */
function following<T>(read: () => T): Readonly<Ref<T>> {
  if (!getCurrentScope())
    throw new Error('useSettings…() runs in a component or an effect scope: it follows the settings until the scope is disposed');
  const value = ref(read()) as Ref<T>;
  const stop = port().subscribe(() => {
    value.value = read();
  });
  onScopeDispose(stop);
  return readonly(value) as Readonly<Ref<T>>;
}

/** App preferences are host-owned and always have one known target. */
export function useAppSettings(): Readonly<Ref<AppSettings | undefined>> {
  return following(() => port().get<AppSettings>({ kind: 'app' }));
}

export function useFeatureSettings<T = unknown>(feature: FeatureRef): Readonly<Ref<T | undefined>> {
  return following(() => port().get<T>({ kind: 'feature', featureRef: feature }));
}

export function usePackSettings<T = unknown>(packId: string, groupId: string): Readonly<Ref<T | undefined>> {
  return following(() => port().get<T>({ kind: 'pack', packId, groupId }));
}

/**
 * Whether the last change was stored, with the store's reasons when it wasn't, and the one way to make one. A form
 * says "Saved" only for a change the store stored.
 */
export function useSettingsSave(writer: Pick<SettingsPort, 'update' | 'reset'>): {
  save: Readonly<Ref<SettingsSaveStatus>>;
  update: SettingsPort['update'];
  reset: SettingsPort['reset'];
} {
  if (!getCurrentScope()) throw new Error('useSettingsSave() runs in a component or an effect scope');
  const save = ref<SettingsSaveStatus>({ status: 'idle', problems: [] });
  let latest = 0;
  let disposed = false;
  onScopeDispose(() => {
    disposed = true;
  });
  async function perform(write: () => Promise<SettingsWriteResult>): Promise<SettingsWriteResult> {
    const request = ++latest;
    save.value = { status: 'saving', problems: [] };
    let result: SettingsWriteResult;
    try {
      result = await write();
    } catch (error) {
      result = { status: 'refused', problems: [String(error)] };
    }
    if (!disposed && latest === request) save.value = { ...result, problems: result.status === 'refused' ? result.problems : [] };
    return result;
  }
  return {
    save: readonly(save),
    update: (target, path, value, condition) => perform(() => updateSettings(writer, target, path, value, condition)),
    reset: (target, path) => perform(() => writer.reset(target, path)),
  };
}

/** Distinguishes startup/reconnection from missing owner values. */
export function useSettingsStatus(): Readonly<Ref<ReturnType<SettingsPort['status']>>> {
  return following(() => port().status());
}

/** Reactive reads remain available when a declaration restricts dependency mutations. */
export interface ReadonlyFeSettingsHandle<T> {
  value: Readonly<Ref<T | undefined>>;
}

export interface FeSettingsHandle<T> extends ReadonlyFeSettingsHandle<T> {
  set(update: SettingUpdate<T>): Promise<SettingsWriteResult>;
  /** All of them, or the one at `path` */
  reset(path?: SettingUpdate<T>['path']): Promise<SettingsWriteResult>;
}

/** One owner's settings: the value, followed until the calling scope is disposed, and what changes it. A pack's `useSettings` is this over the names it declares. */
export function untypedUseSettings<T>(target: SettingsTarget): FeSettingsHandle<T> {
  return {
    value: following(() => port().get<T>(target)),
    set: ({ path, value, condition }) => updateSettings(port(), target, path, value, condition),
    reset: (path) => port().reset(target, path),
  };
}
