import type {
  SettingsTarget,
  SettingsDocument,
  SettingsOverrides,
  SettingsSnapshot,
  SettingsRecovery,
  SettingsRecoveryRequest,
  SettingsWriteCondition,
} from '../types/settings.ts';

/** The settings as packs reach them: the app's, a pack group's or a feature's, by who owns them */
export interface SettingsService {
  get<T = unknown>(target: SettingsTarget): T;
  set(target: SettingsTarget, path: readonly string[], value: unknown, condition?: SettingsWriteCondition): void;
  /** Forgets what was chosen, so the defaults apply again: in the whole target, or in the one setting at `path` */
  reset(target: SettingsTarget, path?: readonly string[]): void;
  onChange(listener: (change: SettingsChange) => void): () => void;
}

/** What the host does with the settings as a whole; packs are given `SettingsService` */
export interface SettingsAdmin extends SettingsService {
  getAll(): SettingsDocument;
  getSnapshot(): SettingsSnapshot;
  /** Boot found stored values the declarations reject: reads refuse until the app restarts. */
  enterRecovery(): void;
  getRecovery(): SettingsRecovery | undefined;
  recover(request: SettingsRecoveryRequest): void;
  getOverrides(): SettingsOverrides;
  replaceAll(document: unknown, condition?: SettingsWriteCondition): void;
  resetAll(): void;
  whileReplacingData<T>(replace: () => Promise<T>): Promise<T>;
}

export type SettingsChange = 'written' | 'replacing' | 'replaced';
