// What the compiler knows from a definition: the names everywhere they are used, and each mistake at the line that made
// it. Nothing here runs anything worth asserting; `npm run typecheck:sdk` is what fails.
import { describe, expectTypeOf, it } from 'vitest';
import {
  bool,
  choice,
  defineFeature,
  definePack,
  entity,
  id,
  json,
  list,
  nullable,
  number,
  object,
  optional,
  record,
  text,
  type ChangesOf,
  type CommandScope,
  type FeatureAsks,
  type FeatureEvents,
  type IdOf,
  type NewOf,
  type RowOf,
  type ServicesOf,
  type SettingsOf,
  type SystemOf,
} from '../../src/define/index.ts';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '../../src/events/index.ts';
import type { AskEnd } from '@apackdev/state';
import { state } from '@apackdev/state';
import type { Draft } from '../../src/fe/draft.ts';
import type { FeatureClient } from '../../src/fe/feature.ts';
import type { Shortcut } from '../../src/utils/shortcut.ts';
import type { Place } from '../../src/fe/place.ts';

/** Checked by the compiler, never called */
const compiles = (_check: () => unknown): void => {};

const Template = entity(
  {
    label: text(),
    category: text({ default: 'General' }),
    inputs: json<Record<string, { label: string }>>({ default: {} }),
    outputSchema: optional(json<object>()),
    status: choice({ options: ['open', 'done'] }),
    parent: nullable(id('Template')),
    owner: optional(id('Person', 'Team')),
  },
  { indexed: ['label'], search: ['label'], shortCode: 'TPL' },
);
type Template = RowOf<typeof Template>;

const templates = defineFeature({
  description: 'Templates',
  entities: { Template },
  settings: {
    limit: number({ default: 20 }),
    sort: choice({ options: { name: 'Name', changed: 'Last changed' }, default: 'name' }),
    folder: optional(text()),
    chat: object({ quick: bool({ default: true }), modes: list(object({ id: text() }), { default: [] }) }),
  },
  views: {
    all: () => [] as Template[],
    byId: ({ id: _id }: { id: IdOf<'Template'> }): Template | null => null,
  },
  commands: {
    add: ({ label }: { label: string }) => ({ id: 'Template-1' as IdOf<'Template'>, label }),
    update: (_: { id: IdOf<'Template'>; changes: ChangesOf<typeof Template> }, { refuse }) => {
      throw refuse('gone', 'That template was deleted');
    },
    load: async ({ path }: { path: string }, { refuse, progress }: CommandScope<'not-found' | 'no-access', { read: number }>) => {
      progress({ read: 1 });
      if (path === '') throw refuse('not-found', 'There is no such file');
      return path.length;
    },
    name: ({ name }: { name: string }, { refuse }: CommandScope<{ taken: { by: string } }>) => {
      if (name === '') throw refuse('taken', 'That name is taken', { by: 'another' });
    },
    count: () => 1,
  },
  services: { render: (label: string) => label.length },
  surface: {
    label: 'Templates',
    icon: 'Sparkle',
    page: './page.vue',
    palette: [
      { id: 'new', title: 'New template', shortcut: 'cmd+n', event: { type: 'NEW' } },
      { id: 'find', title: 'Find in this template', event: { type: 'FIND' } },
    ],
  },
});

declare const client: FeatureClient<typeof templates>;
const template = 'Template-1' as IdOf<'Template'>;

describe('an entity', () => {
  it('types its rows, a new one and a change to one', () => {
    expectTypeOf<Template['label']>().toEqualTypeOf<string>();
    expectTypeOf<Template['outputSchema']>().toEqualTypeOf<object | undefined>();
    expectTypeOf<Template['status']>().toEqualTypeOf<'open' | 'done'>();
    expectTypeOf<Template['parent']>().toEqualTypeOf<IdOf<'Template'> | null>();
    expectTypeOf<Template['owner']>().toEqualTypeOf<IdOf<'Person' | 'Team'> | undefined>();
    expectTypeOf<Template['shortCode']>().toEqualTypeOf<`TPL-${number}`>();
    expectTypeOf<Template['createdAt']>().toEqualTypeOf<number>();
    expectTypeOf<NewOf<typeof Template>>().toEqualTypeOf<{
      label: string;
      status: 'open' | 'done';
      parent: IdOf<'Template'> | null;
      category?: string;
      inputs?: Record<string, { label: string }>;
      outputSchema?: object;
      owner?: IdOf<'Person' | 'Team'>;
    }>();
    expectTypeOf<ChangesOf<typeof Template>['outputSchema']>().toEqualTypeOf<object | null | undefined>();
    expectTypeOf<ChangesOf<typeof Template>['label']>().toEqualTypeOf<string | undefined>();
  });

  it('refuses a field that says what no field can be', () => {
    compiles(() => [
      // @ts-expect-error a default of another type
      text({ default: 3 }),
      // @ts-expect-error a misspelled option
      bool({ defualt: true }),
      // @ts-expect-error a default that is none of the options
      choice({ options: ['open', 'done'], default: 'opened' }),
      // @ts-expect-error a list's default holding another type
      list(text(), { default: [1] }),
      // @ts-expect-error a record's default holding another type
      record(number(), { default: { a: 'b' } }),
      // @ts-expect-error one that may be absent starts as nothing
      optional(text({ default: '' })),
      // @ts-expect-error an index on no field
      entity({ label: text() }, { indexed: ['lable'] }),
      // @ts-expect-error a search over no field
      entity({ label: text() }, { search: { lable: 2 } }),
    ]);
  });
});

describe('a feature', () => {
  it('types what it can be asked, and what its settings and services are', () => {
    expectTypeOf<keyof FeatureAsks<typeof templates>>().toEqualTypeOf<'add' | 'update' | 'load' | 'name' | 'count'>();
    expectTypeOf<SettingsOf<typeof templates>>().toEqualTypeOf<{
      limit: number;
      sort: 'name' | 'changed';
      chat: { quick: boolean; modes: { id: string }[] };
      folder?: string;
    }>();
    expectTypeOf<ServicesOf<typeof templates>['render']>().toEqualTypeOf<(label: string) => number>();
    expectTypeOf<FeatureEvents<typeof templates>>().toEqualTypeOf<never>();
  });

  it('takes the events and asks of its system from the machine itself', () => {
    type Asks = { stop: { args: { force: boolean }; answer: 'stopped' } };
    const running = state<{ data: { count: number } }, { type: 'RUN'; id: string }, Asks>()({
      data: { count: 0 },
      on: { RUN: () => undefined },
      answers: { stop: () => 'stopped' as const },
    });
    const runner = defineFeature({ description: 'Runs', system: running, commands: { list: () => ['a'] } });
    expectTypeOf<FeatureEvents<typeof runner>['type']>().toEqualTypeOf<'RUN'>();
    expectTypeOf<keyof FeatureAsks<typeof runner>>().toEqualTypeOf<'stop' | 'list'>();
    expectTypeOf<FeatureAsks<typeof runner>['stop']['args']>().toEqualTypeOf<{ force: boolean }>();
  });

  it('lets others send a machine what its contract says, and not what the machines it starts report', () => {
    type Contract = {
      incoming: { type: 'RUN'; id: string };
      internal: { type: 'RUN.ENDED'; code: number };
      asks: { stop: { args: { force: boolean }; answer: 'stopped' } };
    };
    const running: SystemOf<Contract> = state<
      { data: { code: number } },
      IncomingOnlyEventsOf<Contract> | Contract['internal'],
      NormalizeAsks<ContractAsks<Contract>>
    >()({
      data: { code: 0 },
      on: { RUN: () => undefined, 'RUN.ENDED': ({ code }) => ({ data: { code } }) },
      answers: { stop: () => 'stopped' as const },
    });
    const runner = defineFeature({ description: 'Runs', system: running });
    expectTypeOf<FeatureEvents<typeof runner>['type']>().toEqualTypeOf<'RUN'>();
    expectTypeOf<keyof FeatureAsks<typeof runner>>().toEqualTypeOf<'stop'>();

    const silent: SystemOf<Pick<Contract, 'asks'>> = state<{}, never, NormalizeAsks<ContractAsks<Pick<Contract, 'asks'>>>>()({
      answers: { stop: () => 'stopped' as const },
    });
    const quiet = defineFeature({ description: 'Takes nothing', system: silent });
    expectTypeOf<FeatureEvents<typeof quiet>>().toEqualTypeOf<never>();

    compiles(() => {
      // @ts-expect-error an event its contract doesn't say
      const wider: SystemOf<Pick<Contract, 'incoming' | 'asks'>> = running;
      return wider;
    });
  });

  it('gives what it searches the text and how to stop, and what it has for a person its system', () => {
    const running = state<{ data: { waiting: Record<string, number> }; states: { idle: {}; busy: {} } }, { type: 'RUN' }>()({
      data: { waiting: {} },
      initial: 'idle',
      states: { idle: {}, busy: {} },
    });
    compiles(() => [
      defineFeature({
        description: 'x',
        system: running,
        search: async ({ text, limit }, { signal }) => {
          expectTypeOf(text).toEqualTypeOf<string>();
          expectTypeOf(limit).toEqualTypeOf<number>();
          expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
          return [{ id: text, title: text, titleMarks: [[0, 1]], open: { type: 'SHOW', at: 1 }, surface: 'code' }];
        },
        attention: ({ at, data }) => {
          expectTypeOf(at).toEqualTypeOf<'idle' | 'busy'>();
          return Object.entries(data.waiting).map(([id, since]) => ({
            id,
            reason: 'waiting',
            title: id,
            since,
            open: { type: 'SHOW' },
          }));
        },
      }),
      defineFeature({ description: 'x', system: running, attention: ({ at }) => (at === 'idle' ? [] : undefined) }),
      defineFeature({
        description: 'x',
        system: running,
        underWay: ({ at, data }) => (at === 'busy' ? Object.keys(data.waiting) : undefined),
      }),
      // @ts-expect-error a line is a text
      defineFeature({ description: 'x', underWay: () => [{ title: 'a' }] }),
      // @ts-expect-error a hit that opens nothing
      defineFeature({ description: 'x', search: ({ text }) => [{ id: text, title: text }] }),
      defineFeature({
        description: 'x',
        // @ts-expect-error a reason there isn't
        attention: () => [{ id: 'a', reason: 'bored', title: 'a', since: 0, open: { type: 'SHOW' } }],
      }),
      // @ts-expect-error a feature with no system has nothing to read of one
      defineFeature({ description: 'x', attention: ({ data }) => data }),
    ]);
  });

  it('refuses a mistake where it is written', () => {
    compiles(() => [
      // @ts-expect-error a misspelled part
      defineFeature({ description: 'x', veiws: {} }),
      // @ts-expect-error a setting that starts as nothing
      defineFeature({ description: 'x', settings: { size: number() } }),
      // @ts-expect-error a settings page with a field that is no setting
      defineFeature({ description: 'x', settings: { size: number({ default: 1 }) }, settingsLayout: [{ fields: ['sise'] }] }),
      // @ts-expect-error a command's arguments are typed by whoever writes it
      defineFeature({ description: 'x', commands: { open: ({ path }) => path } }),
      // @ts-expect-error and a view's
      defineFeature({ description: 'x', views: { open: ({ path }) => path } }),
      defineFeature({
        description: 'x',
        commands: {
          // @ts-expect-error a kind the command doesn't say it refuses as
          open: ({ path }: { path: string }, { refuse }: CommandScope<'taken'>) => refuse('takn', path),
        },
      }),
      defineFeature({
        description: 'x',
        commands: {
          // @ts-expect-error a refusal without what it says it carries
          open: ({ path }: { path: string }, { refuse }: CommandScope<{ taken: { by: string } }>) => refuse('taken', path),
        },
      }),
      defineFeature({
        description: 'x',
        commands: {
          // @ts-expect-error progress of another type
          open: ({ path }: { path: string }, { progress }: CommandScope<'taken', number>) => progress(path),
        },
      }),
      // @ts-expect-error a module named by a path from somewhere else
      defineFeature({ description: 'x', surface: { label: 'X', icon: 'X', page: 'src/features/x/page.vue' } }),
      // @ts-expect-error a page has no panel
      defineFeature({ description: 'x', surface: { label: 'X', icon: 'X', page: './page.vue', panel: './panel.vue' } }),
      // @ts-expect-error Lucide has no icon of this name
      defineFeature({ description: 'x', surface: { label: 'X', icon: 'Sparkel', page: './page.vue' } }),
      defineFeature({
        description: 'x',
        entities: { Template },
        // @ts-expect-error a surface that opens an entity nobody stores
        surface: { label: 'X', icon: 'X', page: './page.vue', opens: ['Tempalte'] },
      }),
      // @ts-expect-error a pack without a name
      definePack({ id: 'x', features: { templates } }),
      definePack({
        id: 'x',
        name: 'X',
        features: { templates },
        settings: {
          assistant: { title: 'Assistant', fields: { name: text({ default: '' }) }, layout: [{ title: 'Who', fields: ['name'] }] },
          // @ts-expect-error a page with a field that is no setting of its group, though it is one of another
          sound: { title: 'Sound', fields: { volume: number({ default: 1 }) }, layout: [{ fields: ['name'] }] },
        },
      }),
      // @ts-expect-error a setting of a group that starts as nothing
      definePack({ id: 'x', name: 'X', features: {}, settings: { sound: { title: 'Sound', fields: { volume: number() } } } }),
    ]);
  });
});

describe('a feature in a component', () => {
  it('answers what its views and commands do', () => {
    compiles(async () => {
      expectTypeOf(client.view.all().data).toEqualTypeOf<Template[] | undefined>();
      expectTypeOf(client.view.byId({ id: template }).data).toEqualTypeOf<Template | null | undefined>();
      client.view.byId(() => undefined);
      client.view.byId(() => client.settings.folder !== undefined && { id: template });

      const added = await client.run.add({ label: 'a' });
      if (added.ok) expectTypeOf(added.value).toEqualTypeOf<{ id: IdOf<'Template'>; label: string }>();
      const counted = await client.run.count();
      if (counted.ok) expectTypeOf(counted.value).toEqualTypeOf<number>();
      expectTypeOf(client.settings.sort).toEqualTypeOf<'name' | 'changed'>();
      expectTypeOf(client.shortcuts).toEqualTypeOf<{ readonly new: Shortcut | undefined; readonly find: Shortcut | undefined }>();
    });
  });

  it('knows each kind a command refuses as, and what comes with it', () => {
    compiles(async () => {
      const loaded = await client.run.load({ path: 'a' }, { heard: ({ read }) => expectTypeOf(read).toEqualTypeOf<number>() });
      if (!loaded.ok) expectTypeOf(loaded.failure.kind).toEqualTypeOf<'not-found' | 'no-access' | AskEnd>();
      const named = await client.run.name({ name: 'a' });
      if (!named.ok && named.failure.kind === 'taken') expectTypeOf(named.failure.by).toEqualTypeOf<string>();
      // One that doesn't say may refuse as anything, and one that is given nothing to refuse with never does
      const updated = await client.run.update({ id: template, changes: {} });
      if (!updated.ok) expectTypeOf(updated.failure.kind).toEqualTypeOf<string>();
      const counted = await client.run.count();
      if (!counted.ok) expectTypeOf(counted.failure.kind).toEqualTypeOf<AskEnd>();
    });
  });

  it('refuses a mistake where it is written', () => {
    compiles(() => [
      // @ts-expect-error no such view
      client.view.byid({ id: template }),
      // @ts-expect-error a view's arguments are its own
      client.view.byId({ di: template }),
      // @ts-expect-error a view that takes nothing
      client.view.all({ id: template }),
      // @ts-expect-error no such command
      client.run.updat({ id: template, changes: {} }),
      // @ts-expect-error an argument left out
      client.run.add(),
      // @ts-expect-error the id of another entity
      client.run.update({ id: 'Thread-1' as IdOf<'Thread'>, changes: {} }),
      // @ts-expect-error a field of another type
      client.run.update({ id: template, changes: { label: 3 } }),
      // @ts-expect-error a field that must be there can't be cleared
      client.run.update({ id: template, changes: { label: null } }),
      client.run.update({ id: template, changes: { outputSchema: null } }),
      // @ts-expect-error no such setting
      client.settings.sorted,
      // @ts-expect-error nothing it lists in the palette
      client.shortcuts.old,
    ]);
  });
});

describe('a page', () => {
  it('goes only to its own places, with what each needs', () => {
    compiles(() => {
      const place = {} as Place<{ Template: { id: IdOf<'Template'> }; archive: {} }>;
      expectTypeOf(place.at('Template')).toEqualTypeOf<Readonly<{ id: IdOf<'Template'> }> | undefined>();
      place.go('Template', { id: template }, { replace: true });
      place.go('archive');
      place.breadcrumbs(() => [{ label: 'Archive', to: { name: 'archive', params: {} } }, { label: undefined }]);
      // @ts-expect-error no such place
      place.go('templates');
      // @ts-expect-error nothing said which one
      place.go('Template');
      // @ts-expect-error a crumb that leads nowhere there is
      place.breadcrumbs(() => [{ label: 'Archive', to: { name: 'archives', params: {} } }]);
    });
  });

  it('saves a draft with what its command takes', () => {
    compiles(() => {
      const form = {} as Draft<Template>;
      form.fields!.label = 'a';
      form.save((changes) => client.run.update({ id: template, changes }));
      form.save((_changes, { label }) => client.run.add({ label }));
      // @ts-expect-error a field the row hasn't got
      form.fields!.lable = 'a';
    });
  });
});
