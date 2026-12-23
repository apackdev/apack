// The settings a feature reads and changes of its own, without reaching into the view that draws them. The
// composables follow the settings for as long as the scope calling them lives, as useShell() does, and refuse to
// start outside a scope, where nothing would ever stop them.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, reactive, readonly } from 'vue';
import { untypedUseSettings, useFeatureSettings, useSettingsSave, useAppSettings } from '../../src/fe/settings.ts';
import { fakeSettings, type FakeSettings } from '../../src/testing/fake-settings.ts';
import { startFeTestRuntime } from '../../src/testing/fe-runtime.ts';
import { bindFeHost, unbindFeHost } from '../../src/runtime/fe-host.ts';
import type { FeatureRef } from '../../src/ids/index.ts';
import { _settingsJsonProblems } from '../../src/framework/settings-json.ts';

const CODE = 'default-setup/code' as FeatureRef;

let settings: FakeSettings;

beforeEach(() => {
  settings = fakeSettings({ app: { projects: ['one'] }, features: { [CODE]: { mdEditorDefault: true } } });
  bindFeHost({
    catalog: {} as never,
    stateSystem: {} as never,
    settings,
    prompts: {} as never,
    client: {} as never,
    packs: {} as never,
  });
});
afterEach(() => unbindFeHost());

/** Runs `body` in a scope, as a component's setup does, and returns it with the scope that holds it */
function inScope<T>(body: () => T): { value: T; stop: () => void } {
  const scope = effectScope();
  const value = scope.run(body)!;
  return { value, stop: () => scope.stop() };
}

it.each(['form', 'handle'] as const)('%s writes detach nested Vue drafts before transport', async (kind) => {
  const target = { kind: 'feature', featureRef: CODE } as const;
  const value = reactive([{ shortcut: reactive({ key: 'F7', modifiers: ['ctrl'], global: true }) }]);
  const condition = readonly({ runId: 'run', expected: { exists: true, value: reactive([{ name: 'before' }]) } });
  let sent: unknown;
  let compared: unknown;
  vi.spyOn(settings, 'update').mockImplementation((_target, _path, value, condition) => {
    sent = structuredClone(value);
    compared = structuredClone(condition);
    return Promise.resolve({ status: 'saved' });
  });
  const scope = inScope(() => (kind === 'form' ? useSettingsSave(settings) : untypedUseSettings<{ modes: typeof value }>(target)));
  const result =
    'update' in scope.value
      ? await scope.value.update(target, ['modes'], value, condition)
      : await scope.value.set({ path: ['modes'], value, condition });
  expect(result).toEqual({ status: 'saved' });
  expect(sent).toEqual([{ shortcut: { key: 'F7', modifiers: ['ctrl'], global: true } }]);
  expect(compared).toEqual({ runId: 'run', expected: { exists: true, value: [{ name: 'before' }] } });
  value[0]!.shortcut.modifiers.push('alt');
  expect(sent).toEqual([{ shortcut: { key: 'F7', modifiers: ['ctrl'], global: true } }]);
  scope.stop();
});

it('does not turn invalid reactive data into valid JSON settings', async () => {
  vi.spyOn(settings, 'update').mockImplementation((_target, _path, value) => {
    const problems = _settingsJsonProblems(value);
    return Promise.resolve(
      problems.length ? { status: 'refused', problems: problems.map((problem) => problem.message) } : { status: 'saved' },
    );
  });
  const scope = inScope(() => useSettingsSave(settings));
  const cycle: Record<string, unknown> = reactive({});
  cycle.self = cycle;
  for (const value of [reactive({ missing: undefined }), reactive({ number: Infinity }), reactive({ date: new Date() }), cycle]) {
    expect((await scope.value.update({ kind: 'app' }, [], value)).status).toBe('refused');
  }
  scope.stop();
});

it('reads host app preferences, and follows it', () => {
  const { value: general, stop } = inScope(() => useAppSettings());
  expect(general.value).toEqual({ projects: ['one'] });

  settings.set({ app: { projects: ['one', 'two'] } });
  expect(general.value).toEqual({ projects: ['one', 'two'] });

  stop();
  settings.set({ app: { projects: [] } });
  expect(general.value).toEqual({ projects: ['one', 'two'] }); // the scope is gone; nothing follows it any more
});

it("reads a feature's own settings, and follows them", () => {
  const { value: code, stop } = inScope(() => useFeatureSettings<{ mdEditorDefault: boolean }>(CODE));
  expect(code.value).toEqual({ mdEditorDefault: true });

  settings.update({ kind: 'feature', featureRef: CODE }, ['mdEditorDefault'], false);
  expect(code.value).toEqual({ mdEditorDefault: false });

  stop();
});

it('changes app and feature preferences at the address the caller named', () => {
  const { value: save, stop } = inScope(() => useSettingsSave(settings));

  save.update({ kind: 'app' }, ['projects'], ['three']);
  save.update({ kind: 'feature', featureRef: CODE }, ['cliPaths', 'git'], '/opt/bin/git');

  expect(settings.updates).toEqual([
    { target: { kind: 'app' }, path: ['projects'], value: ['three'] },
    { target: { kind: 'feature', featureRef: CODE }, path: ['cliPaths', 'git'], value: '/opt/bin/git' },
  ]);
  expect(settings.get({ kind: 'app' })).toEqual({ projects: ['three'] });
  expect(settings.get({ kind: 'feature', featureRef: CODE })).toEqual({ mdEditorDefault: true, cliPaths: { git: '/opt/bin/git' } });
  stop();
});

it('keeps save status local to the form that made the request', async () => {
  const first = inScope(() => useSettingsSave(settings));
  const other = inScope(() => useSettingsSave(settings));
  expect(first.value.save.value).toEqual({ status: 'idle', problems: [] });
  settings.answer({ status: 'refused', problems: ['invalid value'] });
  await first.value.update({ kind: 'app' }, ['projects'], []);
  expect(first.value.save.value).toEqual({ status: 'refused', problems: ['invalid value'] });
  expect(other.value.save.value).toEqual({ status: 'idle', problems: [] });
  first.stop();
  other.stop();
});

it('refuses reactive settings access outside a component or effect scope', () => {
  expect(() => useAppSettings()).toThrow('runs in a component or an effect scope');
  expect(() => useFeatureSettings(CODE)).toThrow('runs in a component or an effect scope');
  expect(() => useSettingsSave(settings)).toThrow('runs in a component or an effect scope');
});

// A test that reads settings it never said anything about can't know what it asserts, so the stand-in says where
// the usable one is instead of answering with an empty document
it('names fakeSettings when a test reaches for settings it did not pass', () => {
  unbindFeHost();
  const stopRuntime = startFeTestRuntime();

  expect(() => inScope(() => useAppSettings())).toThrow(
    'pass settings: fakeSettings({ … }) from @apackdev/sdk/testing to startFeTestRuntime',
  );

  stopRuntime();
});

it('typed handles follow their feature, write through the port and reset its overrides', () => {
  const { value: code, stop } = inScope(() => untypedUseSettings<{ mdEditorDefault: boolean }>({ kind: 'feature', featureRef: CODE }));
  code.set({ path: ['mdEditorDefault'], value: false });
  expect(code.value.value).toEqual({ mdEditorDefault: false });
  code.reset();
  expect(code.value.value).toBeUndefined();
  stop();
  settings.set({ features: { [CODE]: { mdEditorDefault: true } } });
  expect(code.value.value).toBeUndefined();
});

it('resets the one setting a path names', async () => {
  settings.set({ features: { [CODE]: { mdEditorDefault: true, enablePreview: false } } });
  const { value: code, stop } = inScope(() => untypedUseSettings<{ mdEditorDefault: boolean }>({ kind: 'feature', featureRef: CODE }));
  await code.reset(['mdEditorDefault']);
  expect(code.value.value).toEqual({ enablePreview: false });
  stop();
});

it('binds reactive pack-group reads and mutations to one namespaced target', async () => {
  settings.set({ packs: { examples: { assistant: { name: 'Ada' } } } });
  const target = { kind: 'pack', packId: 'examples', groupId: 'assistant' } as const;
  const { value: handle, stop } = inScope(() => untypedUseSettings<{ name: string }>(target));
  expect(handle.value.value).toEqual({ name: 'Ada' });
  await handle.set({ path: ['name'], value: 'Grace' });
  expect(settings.updates).toEqual([{ target, path: ['name'], value: 'Grace' }]);
  expect(handle.value.value).toEqual({ name: 'Grace' });
  stop();
  settings.set({ packs: { examples: { assistant: { name: 'After disposal' } } } });
  expect(handle.value.value).toEqual({ name: 'Grace' });
});

it('uses the explicitly supplied writer even when another settings port is bound to the window', async () => {
  const scoped = fakeSettings({ features: { [CODE]: { count: 1 } } });
  const { value: save, stop } = inScope(() => useSettingsSave(scoped));
  await save.update({ kind: 'feature', featureRef: CODE }, ['count'], 2);
  expect(scoped.get({ kind: 'feature', featureRef: CODE })).toEqual({ count: 2 });
  expect(settings.updates).toEqual([]);
  stop();
});
