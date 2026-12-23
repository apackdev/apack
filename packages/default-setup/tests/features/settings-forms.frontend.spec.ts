// What is typed in a settings form is saved, though the form goes away at once: another part of the settings is opened,
// or another surface. Every text field of every form this pack ships, whether the form saves it on input, change or blur.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as path from 'node:path';
import { nextTick, type Component } from 'vue';
import { system } from '@apackdev/state';
import { describePack } from '@apackdev/sdk/framework';
import { fakeSettings, population, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import type logsState from '#features/logs/fe/state.ts';
import { provide } from '#generated/fe.ts';
import pack from '../../pack.ts';
import { mount, unmountAll } from '../_support/page.ts';

type Field = HTMLInputElement | HTMLTextAreaElement;
interface Declared {
  /** The form's module, from this file */
  form: string;
  defaults: Record<string, unknown>;
}

/** Fields for what is about to be added to a list, which a button or Enter does: typing in one changes no setting */
const ADDED_BY_HAND = [
  'Source to exclude',
  'Trailers removed on commit',
  "New target's name",
  "New target's command",
  "New script's label",
  "New script's command",
];

/** The shell the forms' shortcut fields read, with nothing open in it */
const SHELL = {
  at: 'running.connected',
  data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, commands: [], panelSizes: {} },
};

const components = import.meta.glob<Component>(['../../src/features/*/fe/settings.vue', '../../src/extensions/settings/*.vue'], {
  import: 'default',
  eager: true,
});
/** Every surface's state, typed as one of them: none takes anything to start with */
const states = import.meta.glob<typeof logsState>('../../src/features/*/fe/state.ts', { import: 'default', eager: true });

/** What a form's defaults leave empty: a list a user starts with nothing in has no fields to type in */
const filled: Record<string, Record<string, unknown>> = {
  code: { terminalTargets: [{ id: 'target', label: 'Server', command: 'ssh server' }] },
};

const described = describePack(pack, { version: '0.0.0' });
const forms = population('the settings forms this pack ships', [
  ...Object.entries(pack.definition.features).flatMap(([id, { definition }]) =>
    definition.settingsForm
      ? [[id, declared(`src/features/${id}`, definition.settingsForm, described.features[id].settings)] as const]
      : [],
  ),
  ...Object.entries(pack.definition.settings ?? {}).flatMap(([id, { form }]) =>
    form ? [[id, declared('.', form, described.settings?.[id])] as const] : [],
  ),
]);

/** The form a definition names from the folder `from` */
function declared(from: string, form: string, settings: { readonly defaults: object } | undefined): Declared {
  return { form: path.posix.join('../..', from, form), defaults: { ...settings?.defaults } };
}

let sys: ReturnType<typeof system>;

beforeEach(() => {
  startFeTestRuntime({
    settings: fakeSettings(),
    client: { watchView: () => () => {} },
    stateSystem: { read: () => SHELL, subscribe: () => () => {}, send() {} } as never,
  });
  sys = system({ side: 'window' });
  sys.attach({ tell: () => {}, ask: () => () => {}, follow: () => ({ stop: () => {} }) });
  for (const [path, state] of Object.entries(states)) sys.start(`default-setup/${path.split('/').at(-3)}`, state);
});
afterEach(() => {
  unmountAll();
  sys.stop();
  stopFeTestRuntime();
});

const nameOf = (field: Field) => field.getAttribute('aria-label') ?? field.labels?.[0]?.textContent?.trim() ?? '';
const fields = () =>
  Array.from(document.querySelectorAll<Field>('input, textarea')).filter(
    (field) => !field.readOnly && (field instanceof HTMLTextAreaElement || field.type === 'text' || field.type === 'number'),
  );
/** The fields to type in, by name; the rows of a list are drawn alike, so one of each speaks for them */
const names = () => [...new Set(fields().map(nameOf))];

/** Draws a form over its defaults with every section open, and answers what it saves from then on */
async function open(id: string, { form, defaults }: Declared) {
  const saved = vi.fn<(update: { value: unknown }) => void>();
  await mount(components[form], { settings: { ...structuredClone(defaults), ...filled[id] }, 'onUpdate-setting': saved }, (app) =>
    provide(app, sys),
  );
  for (const section of document.querySelectorAll<HTMLElement>('button[aria-expanded="false"]')) section.click();
  await nextTick();
  return saved;
}

/** Types over what a field holds, and answers what was typed */
async function typeIn(name: string): Promise<string | number> {
  const field = fields().find((each) => nameOf(each) === name)!;
  const typed = field.type === 'number' ? Number((field as HTMLInputElement).min) + 1 : 'Typed last';
  field.focus();
  field.value = String(typed);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  // A browser says a field changed and lost the focus as it is left or taken away, which jsdom doesn't
  field.dispatchEvent(new Event('change', { bubbles: true }));
  field.blur();
  return typed;
}

/** Whether a setting holds `typed`, at any depth */
const holds = (value: unknown, typed: string | number): boolean =>
  value === typed || (typeof value === 'object' && value !== null && Object.values(value).some((part) => holds(part, typed)));

it.each(forms)(
  'the %s form saves what was typed last in each field when it closes at once, and nothing when nothing was typed',
  async (id, declared) => {
    const untouched = await open(id, declared);
    const toTypeIn = names().filter((name) => !ADDED_BY_HAND.includes(name));
    unmountAll();
    expect(untouched).not.toHaveBeenCalled();

    const lost: string[] = [];
    for (const name of toTypeIn) {
      const saved = await open(id, declared);
      const typed = await typeIn(name);
      unmountAll();
      if (!saved.mock.calls.some(([update]) => holds(update.value, typed))) lost.push(name);
    }
    expect(lost).toEqual([]);
  },
);

it('leaves out only fields that are there', async () => {
  const drawn: string[] = [];
  for (const [id, declared] of forms) {
    await open(id, declared);
    drawn.push(...names());
    unmountAll();
  }
  expect(drawn).toEqual(expect.arrayContaining(ADDED_BY_HAND));
});
