// A feature, as a component has it: what it shows, live, what it can be asked to do, how the user set it, and the keys its
// commands have.
import { hasInjectionContext, inject, onScopeDispose, readonly, shallowReactive } from 'vue';
import type { AskFailure, Outcome } from '@apackdev/state';
import type { FeatureAsks, PaletteIdsOf, SettingsOf, ViewsOf } from '../define/feature.ts';
import { untypedAsk, type AskOptions } from '../events/index.ts';
import { resolveName, splitRef, type FeatureRef } from '../ids/refs.ts';
import { boundFeHost } from '../runtime/fe-host.ts';
import type { Shortcut } from '../utils/shortcut.ts';
import { HOST_APPLICATION_REF } from './navigation.ts';
import { PAGE } from './place.ts';
import { plainData } from './plain-data.ts';
import type { HostShellState } from './shell.ts';
import { _useSurfaceData } from './surface-data.ts';
import { untypedUseView, type UseViewOptions, type ViewState } from './views.ts';

/** What a function of arguments answers while there are none to give */
type NotYet = false | 0 | '' | null | undefined;

type ViewOf<View> = View extends (args: infer Args) => infer Result
  ? unknown extends Args
    ? () => ViewState<Result>
    : (args: Args | (() => Args | NotYet), options?: UseViewOptions) => ViewState<Result>
  : never;

type RunOf<Ask> = Ask extends { args: infer Args; answer: infer Answer }
  ? (
      ...given: {} extends Args ? [args?: Args, options?: AskOptions<ProgressOf<Ask>>] : [args: Args, options?: AskOptions<ProgressOf<Ask>>]
    ) => Promise<Outcome<Answer, AskFailure<Ask>>>
  : never;
type ProgressOf<Ask> = Ask extends { progress: infer Progress } ? Progress : never;

/** What a component has of the feature `F` */
export interface FeatureClient<F> {
  /**
   * Its views, by name. Each call follows one until the component is gone, so call it in setup:
   *
   * ```ts
   * const all = view.all();
   * const open = view.byId(() => place.at('Prompt'));
   * ```
   *
   * `open.data` is then what the view answers, now and after every change. Arguments that change are given as a function;
   * while that answers nothing, nothing is asked and there is no data.
   */
  readonly view: { readonly [Name in keyof ViewsOf<F>]: ViewOf<ViewsOf<F>[Name]> };
  /**
   * What it can be asked, by name: its commands, and what its system answers. Each answers how it ended:
   *
   * ```ts
   * const renamed = await run.rename({ id, label });
   * if (!renamed.ok) problem.value = renamed.failure.message;
   * ```
   *
   * `failure.kind` is one of the kinds the command may refuse as, or how any ask can end: `failed` for a bug, and
   * `unavailable`, `abandoned` or `disconnected` when nothing answered. For one that takes a while, `{ signal, heard }`
   * after its arguments stops it and hears what it says before it answers.
   */
  readonly run: { readonly [Name in keyof FeatureAsks<F>]: RunOf<FeatureAsks<F>[Name]> };
  /** Its settings, by name, as they are now */
  readonly settings: Readonly<SettingsOf<F>>;
  /**
   * The keys its commands have now, by the `id` each has in the `palette` of its surface, and nothing for one without. What
   * does the same as a command shows them, since the user may have changed them:
   *
   * ```vue
   * <IconButton :icon="Plus" label="New prompt" :shortcut="shortcuts.new" @click="add" />
   * ```
   */
  readonly shortcuts: { readonly [Id in PaletteIdsOf<F>]: Shortcut | undefined };
}

/**
 * The feature `name`, typed by its definition: `useFeature<typeof prompts>('prompts')`. A bare name is a feature of the
 * pack whose page this is; any other is written `<pack>/<feature>`.
 *
 * A pack's own code takes `useFeature` from `#generated/fe` instead, which knows the pack's features by name:
 * `const { view, run, settings } = useFeature('prompts')`.
 */
export function useFeature<F = never>(name: [F] extends [never] ? never : string): FeatureClient<F> {
  const ref = featureNamed(name);
  let settings: object | undefined;
  let shortcuts: object | undefined;
  return {
    view: byName(
      (view) =>
        (...[args, options]: [args?: unknown, options?: UseViewOptions]) =>
          args === undefined
            ? untypedUseView(ref, view)
            : untypedUseView(ref, view, isCalled(args) ? () => args() || undefined : args, options),
    ),
    run: byName((ask) => (args?: object, options?: AskOptions) => untypedAsk(ref, ask, plainData(args), options)),
    get settings() {
      return (settings ??= settingsOf(ref));
    },
    get shortcuts() {
      return (shortcuts ??= shortcutsOf(ref));
    },
  } as unknown as FeatureClient<F>;
}

function featureNamed(name: string): FeatureRef {
  const page = !name.includes('/') && hasInjectionContext() ? inject(PAGE, undefined) : undefined;
  return resolveName(name, page && splitRef(page)?.packId);
}

const isCalled = (args: unknown): args is () => unknown => typeof args === 'function';

/** An object with a member under any name. The compiler knows which there are, from the definition; a window doesn't */
function byName<T>(member: (name: string) => T): Readonly<Record<string, T>> {
  // Vue asks every object what it is by names of its own
  return new Proxy({}, { get: (_target, name) => (typeof name === 'string' && !name.startsWith('__v_') ? member(name) : undefined) });
}

function shortcutsOf(featureRef: FeatureRef): object {
  const commands = _useSurfaceData(HOST_APPLICATION_REF, ({ windowCommands }: HostShellState) => windowCommands);
  return byName((id) => commands.value?.find(({ key }) => key === `${featureRef}/${id}`)?.shortcut);
}

function settingsOf(featureRef: FeatureRef): object {
  const port = boundFeHost().settings;
  const settings = shallowReactive<Record<string, unknown>>({});
  const read = () => {
    // Nothing while the window is reconnecting: they stay as they were
    const now = port.get<Record<string, unknown>>({ kind: 'feature', featureRef });
    if (!now) return;
    for (const name of Object.keys(settings)) if (!Object.hasOwn(now, name)) delete settings[name];
    Object.assign(settings, now);
  };
  read();
  onScopeDispose(port.subscribe(read));
  return readonly(settings);
}
