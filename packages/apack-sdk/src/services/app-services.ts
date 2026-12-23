// What the app does for a pack's own code, beside keeping its rows.
import { transact } from '../ears/index.ts';
import type { PackSettings } from '../generated/index.ts';
import { resolveName } from '../ids/refs.ts';
import { boundHost } from '../runtime/host-runtime.ts';
import type { SettingsHandle, SettingsTarget } from '../types/settings.ts';
import type { AppDataService } from './app-data.ts';
import type { FilesystemService } from './filesystem.ts';
import type { InferenceService } from './inference.ts';
import type { OnboardingService } from './onboarding.ts';
import type { RunHistory } from './run-history.ts';
import type { UserSecrets } from './secrets.ts';
import { _settingsHandle } from './settings-handle.ts';
import type { SettingsService } from './settings.ts';
import type { TerminalService } from './terminal.ts';

export interface AppServices {
  /** Model calls (text, agents, embeddings, images, speech, transcription, reranking) with the user's provider keys */
  readonly inference: InferenceService;
  /** Files and folders on the user's disk */
  readonly filesystem: FilesystemService;
  readonly terminal: TerminalService;
  /** Any settings by who owns them. A pack's own are nearer in `#generated/settings`, which knows what they hold */
  readonly settings: SettingsService;
  /** The user's API keys, without their values. What a pack keeps secret itself is `ownSecrets` in its `#generated/settings` */
  readonly secrets: UserSecrets;
  /** Flow runs: each run's tree of nodes, recorded while it runs and kept after it ends */
  readonly runHistory: RunHistory;
  /** Reset, back up and restore the app's stored data */
  readonly appData: AppDataService;
  /** Whether the user has been through the app's first steps */
  readonly onboarding: OnboardingService;
}

const bound = () => boundHost().services;

const settings: SettingsService = {
  get: (target) => bound().settings.get(target),
  // A write is a unit of its own, or part of the one it is made in
  set: (target, path, value, condition) => transact(() => bound().settings.set(target, path, value, condition)),
  reset: (target, path) => transact(() => bound().settings.reset(target, path)),
  onChange: (listener) => bound().settings.onChange(listener),
};

/**
 * What the app does for a pack: `services.inference.generateText(…)`, `services.filesystem.writeFile(…)`. Each is looked
 * up when it is used, so a module may import this before the app runs.
 *
 * What the pack does itself is imported from where it is. Logging is `createLogger`, and messages are `#generated/events`.
 */
export const services: AppServices = {
  settings,
  get inference() {
    return bound().inference;
  },
  get filesystem() {
    return bound().filesystem;
  },
  get terminal() {
    return bound().terminal;
  },
  get secrets() {
    const { forPack: _ofAnyPack, ...ofUser } = bound().secrets;
    return ofUser;
  },
  get runHistory() {
    return bound().runHistory;
  },
  get appData() {
    return bound().appData;
  },
  get onboarding() {
    return bound().onboarding;
  },
};

/**
 * What pack `packId` has set, by the names of its features and groups, and what it keeps secret.
 *
 * @internal Its `#generated/settings` alone calls this, with the pack's own id: with another's it would answer that
 * pack's secrets, so the pack rules refuse it in what an author writes.
 */
export function _packSettings<Features, Groups>(packId: string): PackSettings<Features, Groups> {
  const handle = <T>(target: SettingsTarget): SettingsHandle<T> => _settingsHandle(target, settings);
  const secrets = () => bound().secrets.forPack(packId).own;
  return {
    settingsOf: (feature) => handle({ kind: 'feature', featureRef: resolveName(feature, packId) }),
    packSettingsOf: (groupId) => handle({ kind: 'pack', packId, groupId }),
    ownSecrets: {
      get: (name) => secrets().get(name),
      set: (name, value) => secrets().set(name, value),
      delete: (name) => secrets().delete(name),
    },
  };
}
