import { effectScope, nextTick, reactive, watch } from 'vue';
import { describe, expect, it } from 'vitest';
import { useSavedSetting, useSettingsDraft } from '../../src/fe/settings-draft.ts';
import type { SettingsWriteResult } from '../../src/types/settings.ts';

describe('settings form drafts', () => {
  it('refuses to create a watcher outside a component or effect scope', () => {
    expect(() => useSettingsDraft(() => ({ enabled: true }))).toThrow('component or an effect scope');
  });

  it('ignores object key ordering but follows reordered arrays', async () => {
    const props = reactive({ value: { first: { a: 1, b: 2 }, second: ['a', 'b'] } });
    const scope = effectScope();
    const draft = scope.run(() => useSettingsDraft(() => props.value))!;
    try {
      draft.value.first.a = 99;
      props.value = { second: ['a', 'b'], first: { b: 2, a: 1 } };
      await nextTick();
      expect(draft.value.first.a).toBe(99);
      props.value.second = ['b', 'a'];
      await nextTick();
      expect(draft.value).toEqual({ first: { a: 1, b: 2 }, second: ['b', 'a'] });
    } finally {
      scope.stop();
    }
  });

  it('detaches nested edits, follows persisted changes, and preserves drafts across unrelated snapshots', async () => {
    const props = reactive({ settings: { tags: [{ name: 'original' }], enabled: true } });
    const scope = effectScope();
    const draft = scope.run(() => useSettingsDraft(() => props.settings.tags))!;
    try {
      draft.value[0]!.name = 'pending';
      expect(props.settings.tags[0]!.name).toBe('original');
      props.settings = { tags: [{ name: 'original' }], enabled: false };
      await nextTick();
      expect(draft.value[0]!.name).toBe('pending');
      props.settings.tags = [{ name: 'reset' }];
      await nextTick();
      expect(draft.value).toEqual([{ name: 'reset' }]);
    } finally {
      scope.stop();
    }
    props.settings.tags = [{ name: 'after disposal' }];
    await nextTick();
    expect(draft.value).toEqual([{ name: 'reset' }]);
  });

  it('follows an optional field arriving and being cleared', async () => {
    const props = reactive<{ value?: string }>({});
    const scope = effectScope();
    const draft = scope.run(() => useSettingsDraft(() => props.value))!;
    try {
      expect(draft.value).toBeUndefined();
      props.value = 'configured';
      await nextTick();
      expect(draft.value).toBe('configured');
      delete props.value;
      await nextTick();
      expect(draft.value).toBeUndefined();
    } finally {
      scope.stop();
    }
  });
});

describe('a setting saved with each change', () => {
  /** The stored list, saved as the settings are: a save names the value it replaces, and is answered when told to be */
  function over(initial: string[]) {
    const props = reactive({ value: initial });
    const saves: { value: string[]; answer: () => Promise<void> }[] = [];
    const scope = effectScope();
    const setting = scope.run(() =>
      useSavedSetting(
        () => props.value,
        (value: string[]) =>
          new Promise<SettingsWriteResult>((resolve) => {
            const replaces = [...props.value];
            saves.push({
              value,
              answer: async () => {
                const isCurrent = JSON.stringify(replaces) === JSON.stringify(props.value);
                if (isCurrent) props.value = [...value];
                resolve(isCurrent ? { status: 'saved' } : { status: 'refused', problems: ['It was changed elsewhere'] });
                for (let turn = 0; turn < 4; turn++) await nextTick();
              },
            });
          }),
      ),
    )!;
    return { props, saves, setting, shown: () => setting.value.value, stop: () => scope.stop() };
  }

  it('is refused outside a component or effect scope', () => {
    expect(() =>
      useSavedSetting(
        () => 1,
        () => Promise.resolve({ status: 'saved' }),
      ),
    ).toThrow('component or an effect scope');
  });

  it('stores the last of several quick changes, saving one at a time', async () => {
    const { props, saves, setting, shown, stop } = over(['a', 'b', 'c']);
    try {
      setting.change(['a', 'c', 'b']);
      setting.change(['c', 'a', 'b']);
      setting.change(['c', 'b', 'a']);
      expect(shown()).toEqual(['c', 'b', 'a']);
      expect(saves.map(({ value }) => value)).toEqual([['a', 'c', 'b']]);

      await saves[0]!.answer();
      expect(shown(), 'the first one stored does not take back the ones after it').toEqual(['c', 'b', 'a']);
      expect(saves.map(({ value }) => value)).toEqual([
        ['a', 'c', 'b'],
        ['c', 'b', 'a'],
      ]);

      const drawn = shown();
      await saves[1]!.answer();
      expect(props.value).toEqual(['c', 'b', 'a']);
      expect(shown(), 'what is drawn from an object stays drawn from it').toBe(drawn);
      expect(saves).toHaveLength(2);
    } finally {
      stop();
    }
  });

  it('tells what is read of its own changes from what comes from elsewhere', async () => {
    const { props, saves, setting, stop } = over(['a']);
    const reads: { value: string; isSaving: boolean }[] = [];
    const unwatch = watch(
      () => props.value,
      ([value]) => reads.push({ value: value!, isSaving: setting.isSaving.value }),
    );
    try {
      setting.change(['b']);
      setting.change(['c']);
      await saves[0]!.answer();
      await saves[1]!.answer();
      props.value = ['d'];
      await nextTick();
      expect(reads).toEqual([
        { value: 'b', isSaving: true },
        { value: 'c', isSaving: true },
        { value: 'd', isSaving: false },
      ]);
    } finally {
      unwatch();
      stop();
    }
  });

  it('shows what is stored when a save is refused, and saves nothing made to it over that', async () => {
    const { props, saves, setting, shown, stop } = over(['a', 'b']);
    try {
      setting.change(['b', 'a']);
      setting.change(['b']);
      props.value = ['a', 'b', 'from another window'];
      await nextTick();
      expect(shown()).toEqual(['b']);

      await saves[0]!.answer();
      expect(shown()).toEqual(['a', 'b', 'from another window']);
      expect(saves).toHaveLength(1);

      setting.change(['a']);
      await saves[1]!.answer();
      expect(props.value).toEqual(['a']);
    } finally {
      stop();
    }
  });

  it('follows a change made elsewhere, one made as its own save was answered too', async () => {
    const { props, saves, setting, shown, stop } = over(['a']);
    try {
      props.value = ['a', 'b'];
      await nextTick();
      expect(shown()).toEqual(['a', 'b']);

      setting.change(['b', 'a']);
      const answered = saves[0]!.answer();
      props.value = ['c'];
      await answered;
      expect(shown()).toEqual(['c']);
    } finally {
      stop();
    }
  });
});
