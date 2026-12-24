// The settings as this window holds them, and the changes made here: what every settings form, every pack's
// `useSettings` and the shell read. The store that keeps them is the backend's.
import { _settingsJsonProblems } from '@apackdev/sdk/framework';
import type { FeatureRef } from '@apackdev/sdk/ids';
import type { SettingsPort } from '@apackdev/sdk/fe';
import { isEqual } from '@apackdev/sdk/utils/pure';
import {
  settingsTargetPath,
  type SettingsRecovery,
  type SettingsRecoveryRequest,
  type SettingsSnapshot,
  type SettingsWriteCondition,
  type SettingsWriteResult,
} from '@apackdev/sdk/types';
import type { AskOutcome } from '../features/commands.ts';
import type { SettingsChanges, SettingsView } from '../features/settings/asks.ts';
import { getIn } from '../features/settings/document.ts';
import { createFollowed, type FollowView } from './followed.ts';

/** Asks the backend's settings for a change. Always answered: `disconnected` when the connection ends first */
export type AskSettings = <K extends keyof SettingsChanges>(
  name: K,
  args: SettingsChanges[K]['args'],
) => Promise<AskOutcome<SettingsChanges, keyof SettingsChanges>>;

const refused = (...problems: string[]): SettingsWriteResult => ({ status: 'refused', problems });

export function createWindowSettings(follow: FollowView<SettingsView>, ask: AskSettings) {
  const settings = createFollowed('window-settings', follow);
  const snapshot = (): SettingsSnapshot | undefined => {
    const held = settings.value();
    return held && 'snapshot' in held ? held.snapshot : undefined;
  };
  const recovery = (): SettingsRecovery | undefined => {
    const held = settings.value();
    return held && 'recovery' in held ? held.recovery : undefined;
  };

  async function change<K extends keyof SettingsChanges>(name: K, args: SettingsChanges[K]['args']): Promise<SettingsWriteResult> {
    if (settings.status() !== 'ready') return refused("The settings aren't available right now. Try again in a moment.");
    // Sent, a value JSON has no word for would arrive as another
    if (_settingsJsonProblems(args).length) return refused('Settings changes must contain ordinary JSON data.');
    const outcome = await ask(name, args);
    if (outcome.ok) return { status: 'saved' };
    return refused(...(outcome.failure.kind === 'refused' ? outcome.failure.problems : [outcome.failure.message]));
  }

  const port: SettingsPort = {
    // The caller's to change: a form edits what it is given
    get: <T>(target: Parameters<SettingsPort['get']>[0]) =>
      structuredClone(getIn(snapshot()?.values, settingsTargetPath(target))) as T | undefined,
    status() {
      const status = settings.status();
      if (status !== 'ready') return status;
      // No pack runs while the stored settings are invalid, so to whatever reads the port there are none yet
      return snapshot()?.status ?? 'loading';
    },
    subscribe: settings.subscribe,
    async update(target, path, value, condition) {
      const now = snapshot();
      if (!now) return refused("The settings aren't available right now. Try again in a moment.");
      const shown = getIn(now.values, [...settingsTargetPath(target), ...path]);
      return change('update', {
        target,
        path: [...path],
        value,
        // Unless the caller says what it was editing, it was editing what this window shows
        condition: condition ?? { runId: now.runId, expected: shown === undefined ? { exists: false } : { exists: true, value: shown } },
      });
    },
    reset: (target, path) => change('reset', { target, ...(path && { path }) }),
  };

  return {
    port,
    connect: settings.connect,
    disconnect: settings.disconnect,
    /** Calls `listener` with a feature's settings whenever they become others. The first this window loads are no change */
    onFeatureChanged(listener: (featureRef: FeatureRef, settings: unknown) => void): () => void {
      let before = snapshot();
      return settings.subscribe(() => {
        const now = snapshot();
        if (!now || now === before) return;
        const known = before;
        before = now;
        if (!known) return;
        for (const [ref, value] of Object.entries(now.values.features)) {
          if (!isEqual(known.values.features[ref], value)) listener(ref as FeatureRef, structuredClone(value));
        }
      });
    },
    getSnapshot: () => structuredClone(snapshot()),
    /** What is wrong with the stored settings, while the app runs without them: until it is started again */
    getRecovery: () => structuredClone(recovery()),
    recover: (request: SettingsRecoveryRequest) => change('recover', { request }),
    replaceAll: (data: unknown, condition: SettingsWriteCondition) => change('replace', { data, condition }),
    resetAll: () => change('resetAll', {}),
  };
}

export type WindowSettings = ReturnType<typeof createWindowSettings>;
