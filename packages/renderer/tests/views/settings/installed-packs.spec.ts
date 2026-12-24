// The packs that are installed: what each is and what is wrong with it, and what is asked of the app to change one
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppPackSourceSummary, InstalledPackSummary, PackListView } from '@apackdev/host/fe';
import { openSettings } from '@apackdev/sdk/fe';
import type { PackManifest } from '@apackdev/sdk/framework';
import { byRole, fakePrompts, settle } from '@apackdev/sdk/testing/fe';
import { packChanges } from '@/runtime/pack-changes';
import { arrived } from '../../transport/main-process.ts';
import { openSettingsWindow, settingsOf, type SettingsWindow } from './settings-window.ts';

/** An installed pack that has nothing in it, and what is given of it */
const pack = ({ id = 'memo-pack', name = 'Memos', ...given }: Partial<InstalledPackSummary> = {}): InstalledPackSummary => ({
  id,
  name,
  manifest: { id, name, version: '1.0.0', features: {} },
  dir: `/packs/${id}`,
  updatesWith: 'user',
  enabled: true,
  contentOffers: [],
  contentKept: [],
  ...given,
});
const timer = pack({ id: 'timer-pack', name: 'Timer' });
const shipped = (id: string, name: string, version = '2.0.0'): AppPackSourceSummary => ({ id, name, version, sourceRevision: `${id} now` });

let isSure: boolean;
let settingsWindow: SettingsWindow;
beforeEach(async () => {
  isSure = true;
  settingsWindow = await openSettingsWindow({
    settings: settingsOf(),
    prompts: fakePrompts({ confirm: () => isSure }),
    packs: [{ id: 'writing', features: { pages: { designation: 'pages' } } }],
  });
  await settingsWindow.draw();
  await openPage();
});
afterEach(async () => {
  // What a case left unanswered would end with the window, and be told to nobody
  for (const [at, ask] of settingsWindow.backend.asked.entries()) if (!answered.has(ask)) await answer(DONE, at);
  await settingsWindow.close();
});

const openPage = async (page: Parameters<typeof openSettings>[0] = 'packs') => {
  openSettings(page);
  await settle();
};
const show = async (packs: InstalledPackSummary[], more: Partial<PackListView> = {}) => {
  const value: PackListView = { packs, appPackSources: [], appPackSourceProblems: [], ...more };
  settingsWindow.backend.show('host/packs list', { ok: true, value, commit: 0 });
  await arrived();
};
const click = async (role: string, name: string, within?: string) => {
  if (within === undefined) byRole(role, name).click();
  else inside(within, name).click();
  await settle();
};
/** A button of a pack's own, of which each has one */
const inside = (group: string, name: string) =>
  [...byRole('group', group).querySelectorAll<HTMLElement>('button')].find(
    (button) => (button.getAttribute('aria-label') ?? button.textContent!.trim()) === name,
  )!;
/** Takes one of what the menu of a pack offers */
const choose = async (name: string, action: string) => {
  await click('button', `Actions for ${name}`);
  await click('menuitem', action);
};
const write = async (name: string, value: string) => {
  const field = byRole('textbox', name) as HTMLInputElement;
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
};
const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim();
const said = (name = 'Memos') => text(byRole('group', name));
const alerts = () => [...document.querySelectorAll('[role="alert"]')].map(text);
const asked = () => settingsWindow.backend.asked.map(({ name, args }) => [name, args]);
const isOn = (name = 'Memos') => byRole('switch', name).getAttribute('aria-checked') === 'true';

type Answer = Parameters<SettingsWindow['backend']['asked'][number]['answer']>[0];
const DONE: Answer = { ok: true, value: undefined };
const refused = (message: string): Answer => ({ ok: false, failure: { kind: 'refused', message } });
const answered = new WeakSet<object>();
/** Answers what was asked last, or the ask of this place */
const answer = async (outcome: Answer = DONE, at = -1) => {
  const ask = settingsWindow.backend.asked.at(at)!;
  answered.add(ask);
  ask.answer(outcome);
  await settle();
};

describe('what is said of a pack', () => {
  it('has what its manifest says of it, whether or not any of it runs', async () => {
    const manifest: PackManifest = {
      id: 'memo-pack',
      name: 'Memos',
      version: '1.0.0',
      description: 'What is not to be forgotten',
      hostVersion: '^0.4.0',
      features: {
        memos: {
          description: 'Write memos.',
          designation: 'notes',
          system: true,
          services: ['memos'],
          entities: { Memo: { required: [] }, Pile: { required: [] } },
          relations: { memo_of: {} },
        },
      },
      migrations: { pack: { '1.0.0': 'Piles' } },
    };
    await show([pack({ enabled: false, manifest })]);
    await click('button', 'Memos');
    await click('button', 'Contents');
    expect(isOn()).toBe(false);
    for (const fact of [
      '1.0.0',
      'What is not to be forgotten',
      'memo-pack',
      'apack ^0.4.0',
      '1 feature, 2 entity types, 1 relation kind, 1 migration',
      'Write memos.',
      'system · services: memos',
      'Memo, Pile',
      'memo_of',
    ]) {
      expect(said()).toContain(fact);
    }
  });

  it('has why it doesn’t run, without opening it', async () => {
    await show([pack({ loadProblem: 'its snapshot is format 2' })]);
    expect(said()).toContain('This pack isn’t running: its snapshot is format 2');
  });

  it('names one whose build can’t be read by what there is', async () => {
    await show([pack({ name: 'memo-pack', manifest: undefined, loadProblem: 'its build can’t be read' })]);
    await click('button', 'memo-pack');
    expect(said('memo-pack')).toContain('Couldn’t be read');
    expect(said('memo-pack')).not.toContain('undefined');
  });

  it('has where its next version comes from, and why the app’s own can’t be used', async () => {
    await show([
      pack({ updatesWith: 'app', appSourceProblem: 'two folders hold it' }),
      pack({ id: 'b', name: 'B', installedFrom: 'acme/b' }),
    ]);
    await click('button', 'Memos');
    await click('button', 'B');
    expect(said()).toContain('With apack');
    expect(said()).toContain('two folders hold it');
    expect(said('B')).toContain('From acme/b');
  });
});

it('keeps the list when it can’t be loaded again, and says so over it', async () => {
  await show([pack()]);
  settingsWindow.backend.show('host/packs list', { ok: false, error: 'the list is broken', commit: 0 });
  await arrived();
  expect(alerts()).toEqual([expect.stringContaining('Couldn’t load the packs again: the list is broken')]);
  expect(said()).toContain('1.0.0');
});

it('says that they are on their way, why they could not be loaded, or that there are none', async () => {
  expect(document.body.textContent).toContain('Loading the packs');
  settingsWindow.backend.show('host/packs list', { ok: false, error: 'the list is broken', commit: 0 });
  await arrived();
  expect(alerts()).toEqual([expect.stringMatching(/Couldn’t load the packs.*the list is broken/)]);
  await show([]);
  expect(alerts()).toEqual([]);
  expect(document.body.textContent).toContain('No packs installed');
});

// A decision is about what the user made themselves: one whose newer version is waiting can be taken, and one the pack
// dropped can't, since there is no version to take
describe('what a pack changed that the user had changed too', () => {
  const update = { key: 'a', label: 'Action “Echo”', kind: 'update' as const, parts: ['actionFn'], contentHash: 'v2' };
  const removed = { key: 'b', label: 'Action “Gone”', kind: 'removed' as const, parts: ['inputs'] };
  const kept = { key: 'c', label: 'Flow “Weekly”' };
  const buttons = (group: string) => [...byRole('group', group).querySelectorAll('button')].map(text);

  it('is counted on its row, and says nothing where there is nothing to decide', async () => {
    await show([pack({ contentOffers: [update, removed] }), timer]);
    expect(said()).toContain('The pack changed 2 items that you also changed.');
    expect(said('Timer')).not.toContain('changed');
    await click('button', 'Choose what to keep');
    expect(byRole('group', update.label)).toBeDefined();
  });

  it('can be taken, kept or deleted, as far as each can', async () => {
    await show([pack({ contentOffers: [update, removed], contentKept: [kept] })]);
    await click('button', 'Memos');
    expect(text(byRole('group', update.label))).toContain('You changed actionFn. Memos 1.0.0 comes with a different version');
    expect(buttons(update.label)).toEqual(['Use the pack’s version', 'Keep mine']);
    expect(text(byRole('group', removed.label))).toContain('Memos no longer includes this item');
    expect(buttons(removed.label)).toEqual(['Keep mine', 'Delete']);

    await click('button', 'Use the pack’s version', update.label);
    await answer();
    await click('button', 'Keep mine', update.label);
    await answer();
    await click('button', 'Delete', removed.label);
    await answer();
    await click('button', `Use the pack’s version of ${kept.label}`);
    const of = (key: string) => ({ packId: 'memo-pack', key });
    expect(asked()).toEqual([
      ['restoreContentItem', of('a')],
      ['dismissContentOffer', of('a')],
      ['deleteContentItem', of('b')],
      ['restoreContentItem', of('c')],
    ]);
  });

  it('goes from one decision to the next with the focus, and says which one was refused', async () => {
    await show([pack({ contentOffers: [update, removed] })]);
    await click('button', 'Memos');
    inside(update.label, 'Keep mine').focus();
    await click('button', 'Keep mine', update.label);
    await answer(refused('the item is being written'));
    expect(alerts()).toEqual(['Couldn’t keep your version of Action “Echo”: the item is being written']);

    inside(update.label, 'Keep mine').focus();
    await click('button', 'Keep mine', update.label);
    await answer();
    await show([pack({ contentOffers: [removed] })]);
    await settle();
    expect(document.activeElement).toBe(inside(removed.label, 'Keep mine'));
    expect(alerts()).toEqual([]);
  });
});

it('has how many of its pages are deleted, and brings them back', async () => {
  await show([pack()]);
  await click('button', 'Memos');
  const showDeleted = async (deleted: Record<string, number>) => {
    settingsWindow.backend.show('writing/pages deletedOfPacks', { ok: true, value: deleted, commit: 0 });
    await arrived();
  };
  await showDeleted({ 'timer-pack': 3 });
  expect(said()).not.toContain('deleted');
  await showDeleted({ 'memo-pack': 1 });
  expect(said()).toContain('One page from this pack was deleted. Restore it');
  await showDeleted({ 'memo-pack': 2 });
  expect(said()).toContain('2 pages from this pack were deleted.');

  await click('button', 'Restore them');
  expect(asked()).toEqual([['restoreShipped', { pack: 'memo-pack' }]]);
  await answer(refused('they can’t be read'));
  expect(alerts()).toEqual(['Couldn’t restore the pages of Memos: they can’t be read']);

  await click('button', 'Restore them');
  await answer();
  await showDeleted({});
  expect(said()).not.toContain('deleted');
  expect(alerts()).toEqual([]);
});

describe('turning a pack off and on', () => {
  it('shows what it is being turned to until the list says so, and what it is when that was refused', async () => {
    await show([pack(), timer]);
    await click('switch', 'Memos');
    await click('switch', 'Timer');
    expect(asked()).toEqual([
      ['toggleEnabled', { packId: 'memo-pack' }],
      ['toggleEnabled', { packId: 'timer-pack' }],
    ]);
    expect([isOn(), isOn('Timer')]).toEqual([false, false]);

    await answer(refused('Timer is needed'));
    expect(isOn('Timer')).toBe(true);
    expect(alerts()).toEqual(['Couldn’t turn Timer off: Timer is needed']);
    await show([pack({ enabled: false }), timer]);
    await answer(DONE, 0);
    expect(isOn()).toBe(false);
  });
});

describe('moving a pack to another version', () => {
  it('takes the one the app has for a pack that updates with it, as it was shown', async () => {
    await show([pack({ updatesWith: 'app', enabled: false, appUpdate: shipped('memo-pack', 'Memos', '1.0.1') })]);
    await click('button', 'Update to 1.0.1');
    expect(asked()).toEqual([['updateFromApp', { packId: 'memo-pack', sourceRevision: 'memo-pack now' }]]);
    expect(said()).toContain('Updating…');
  });

  it('takes the newest of where another came from, and says why it couldn’t', async () => {
    await show([pack({ availableVersion: '1.2.0' })]);
    await click('button', 'Update to 1.2.0');
    expect(asked()).toEqual([['update', { packId: 'memo-pack' }]]);
    await answer(refused('GitHub answered 403'));
    expect(alerts()).toEqual(['Couldn’t update Memos: GitHub answered 403']);
    expect(byRole('button', 'Update to 1.2.0')).toBeDefined();
  });

  it('asks before the app’s version is restored, and takes the one that was shown then', async () => {
    await show([pack()], { appPackSources: [shipped('memo-pack', 'Memos')] });
    isSure = false;
    await choose('Memos', 'Restore the built-in version…');
    expect(settingsWindow.prompts.confirmations.at(-1)).toMatchObject({
      title: 'Restore the built-in version of Memos?',
      action: 'Restore',
    });
    expect(asked()).toEqual([]);

    // Another takes its place while the question is open
    let agree!: (isSure: boolean) => void;
    settingsWindow.prompts.confirm = () => new Promise((resolve) => (agree = resolve));
    await choose('Memos', 'Restore the built-in version…');
    await show([pack()], { appPackSources: [{ ...shipped('memo-pack', 'Memos'), sourceRevision: 'another' }] });
    agree(true);
    await settle();
    expect(asked()).toEqual([['restore', { packId: 'memo-pack', sourceRevision: 'memo-pack now' }]]);
  });

  it('puts one’s own in its place, the app’s packs too', async () => {
    await show([pack({ updatesWith: 'app' })]);
    await choose('Memos', 'Replace with your own…');
    await write('Source', '~/packs/memos');
    await click('button', 'Replace');
    expect(asked()).toEqual([['replace', { packId: 'memo-pack', packSlug: '~/packs/memos', sourceKind: 'local' }]]);
    await answer(refused('This is the pack "notes-pack", not "memo-pack"'));
    expect(text(byRole('dialog', 'Replace Memos'))).toContain('This is the pack "notes-pack"');
    await click('button', 'Replace');
    await answer();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

it('removes a pack once that was agreed to, one that comes with the app too', async () => {
  await show([pack({ updatesWith: 'app' })]);
  isSure = false;
  await choose('Memos', 'Remove…');
  expect(settingsWindow.prompts.confirmations).toMatchObject([{ title: 'Remove Memos?', danger: true }]);
  expect(asked()).toEqual([]);
  isSure = true;
  await choose('Memos', 'Remove…');
  expect(asked()).toEqual([['uninstall', { packId: 'memo-pack' }]]);
});

it('lists what comes with the app and isn’t installed apart, to be put back or replaced', async () => {
  const problem = { id: 'other-pack', message: 'two folders hold it' };
  await show([pack()], {
    appPackSources: [shipped('memo-pack', 'Memos'), shipped('timer-pack', 'Timer')],
    appPackSourceProblems: [problem],
  });
  const missing = byRole('heading', 'Not installed').closest('section')!;
  expect([...missing.querySelectorAll('[role="group"]')].map((row) => row.getAttribute('aria-label'))).toEqual(['Timer']);
  expect(document.body.textContent).toContain('The version of other-pack that comes with apack can’t be used: two folders hold it');

  await click('button', 'Install', 'Timer');
  expect(asked()).toEqual([['restore', { packId: 'timer-pack', sourceRevision: 'timer-pack now' }]]);
  await answer(refused('it changed'));
  expect(alerts()).toEqual(['Couldn’t install Timer: it changed']);
  await choose('Timer', 'Replace with your own…');
  expect(byRole('dialog', 'Replace Timer')).toBeDefined();
});

describe('installing a pack', () => {
  const open = async () => {
    await show([timer]);
    await click('button', 'Install…');
  };

  it.each([
    ['acme/memos@v1', undefined],
    ['https://example.com/memos.tgz', undefined],
    ['/packs/memos', 'local'],
    ['./memos', 'local'],
    ['C:\\packs\\memos', 'local'],
  ])('takes %s from where it is', async (packSlug, sourceKind) => {
    await open();
    await write('Source', ` ${packSlug} `);
    await click('button', 'Install');
    expect(asked()).toEqual([['install', { packSlug, sourceKind }]]);
  });

  it('takes a folder that was chosen', async () => {
    Object.assign(window.electronAPI!.fileUtils, { selectDirectory: async () => '/packs/chosen' });
    try {
      await open();
      await click('button', 'Choose a folder…');
      expect((byRole('textbox', 'Source') as HTMLInputElement).value).toBe('/packs/chosen');
    } finally {
      Reflect.deleteProperty(window.electronAPI!.fileUtils, 'selectDirectory');
    }
  });

  it('keeps what was typed when it is refused, and says why until it is changed', async () => {
    await open();
    await write('Source', 'acme/memos');
    await click('button', 'Install');
    await answer(refused('no release has a build'));
    expect(text(byRole('dialog', 'Install a pack'))).toContain('no release has a build');
    await write('Source', 'acme/memos@v1');
    expect(text(byRole('dialog', 'Install a pack'))).not.toContain('no release has a build');
  });

  it('goes on when its dialog and the page are closed, is shown there again, and then says how it ended', async () => {
    await open();
    await write('Source', 'acme/memos');
    await click('button', 'Install');
    await click('button', 'Cancel');
    expect(document.body.textContent).toContain('Installing acme/memos…');
    await openPage('application');
    await openPage();
    await show([timer]);
    expect(document.body.textContent).toContain('Installing acme/memos…');

    await answer(refused('no release has a build'));
    expect(document.body.textContent).not.toContain('Installing acme/memos…');
    expect([...packChanges]).toEqual([]);
    expect(settingsWindow.prompts.notices).toEqual([
      { kind: 'error', title: 'Couldn’t install acme/memos', text: 'no release has a build' },
    ]);
  });
});

it('says what a check for updates found', async () => {
  const status = () => document.querySelector('[role="status"]')?.textContent;
  const check = async (packs: InstalledPackSummary[]) => {
    await click('button', 'Check for updates');
    await show(packs);
    await answer();
    return status();
  };
  await show([pack(), timer]);
  expect(await check([pack(), timer])).toBe('All packs are up to date');
  expect(await check([pack({ availableVersion: '1.2.0' }), timer])).toBe('1 update available');
  expect(await check([pack({ updateCheckError: 'GitHub answered 403' }), timer])).toBe('Couldn’t check every pack');
  await click('button', 'Memos');
  expect(said()).toContain('GitHub answered 403');
  await click('button', 'Check for updates');
  await answer(refused('there is no connection'));
  expect(alerts()).toEqual(['Couldn’t check for updates: there is no connection']);
});
