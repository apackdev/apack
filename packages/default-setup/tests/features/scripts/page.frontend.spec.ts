// The Scripts page as a person uses it, over the backend it has in the app
import { choose, openPage, write } from '../../_support/flows-window.ts';
import { defineAction, definePack, paramsSchema, text } from '@apackdev/sdk/define';
import { describePack } from '@apackdev/sdk/framework';
import { settles } from '@apackdev/sdk/testing';
import { byRole, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import { registerPack, unregisterPack } from '@apackdev/tools/testing/harness';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ask } from '#generated/events.ts';
import { scriptFile } from '#features/scripts/model/transfer.ts';
import { palette } from '#features/scripts/offers.ts';
import { all, byId } from '#features/scripts/views.ts';
import { answered } from '../../_support/asks.ts';
import { openPopover } from '../../_support/popover.ts';

const SAY = 'my-pack/say';
const pack = definePack({
  id: 'my-pack',
  name: 'My pack',
  features: {},
  scripts: [
    defineAction({
      id: 'say',
      label: 'Say it',
      category: 'Reach me',
      params: { words: text() },
      run: ({ params }) => `Said ${params.words}`,
    }),
  ],
});
/** The text of what the script does, which is what the app has of it */
const SAY_CODE = describePack(pack, { version: '1.0.0' }).scripts![0]!.code;

beforeEach(() => registerPack(pack));
afterEach(() => {
  unmountAll();
  unregisterPack('my-pack');
  delete (window as { electronAPI?: unknown }).electronAPI;
});

const page = () => document.body.textContent!.replace(/\s+/g, ' ');
const field = (name: string) => byRole('textbox', name) as HTMLInputElement;
const row = (label: string) =>
  settles(() => {
    const found = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((item) => item.textContent!.includes(label));
    if (!found) throw new Error(`No row says ${label}: ${page()}`);
    return found;
  });
const own = () => all().filter(({ origin }) => origin === 'own');

/** Opens a script from the list */
async function open(label: string) {
  (await row(label)).click();
  await settles(() => field('Name'));
}

/** The files a person chooses, by name */
function choosing(files: Record<string, string>) {
  const fileUtils = { selectPath: async () => Object.keys(files), readFile: async (path: string) => files[path] };
  Object.assign(window, { electronAPI: { fileUtils } });
}

const fileOf = (script: { id: string; label: string }) =>
  scriptFile({ kind: 'action', category: 'Reach me', params: paramsSchema({ words: text() }), code: SAY_CODE, ...script });

it('leaves the keys in what is open over the window as a script comes up, which would close', async () => {
  await openPage('scripts');
  const over = await openPopover();
  await open('Say it');
  await settle();
  expect(over.hasKeys()).toBe(true);
});

describe('the list of scripts', () => {
  it('makes one, whose name is what is written first', async () => {
    await openPage('scripts');
    await choose(byRole('button', 'New'), 'Action');
    const name = await settles(() => field('Name'));
    await settles(() => expect(document.activeElement).toBe(name));
    expect([name.value, name.selectionStart, name.selectionEnd]).toEqual(['New action', 0, 'New action'.length]);

    await write(name, 'Greet');
    await press('s', { ctrlKey: true });
    await settles(() => expect(own()).toMatchObject([{ kind: 'action', label: 'Greet' }]));
  });

  it('says which file it could not read, and why, and takes in none of them', async () => {
    const { prompts } = await openPage('scripts');
    choosing({ '/tmp/greet.json': fileOf({ id: 'mine/greet', label: 'Greet' }), '/tmp/photo.json': 'GIF89a' });
    await choose(byRole('button', 'Import and export'), 'Import…');
    await settles(() => expect(prompts.notices).toHaveLength(1));
    expect(prompts.notices[0]).toMatchObject({ kind: 'error', title: 'Nothing was imported' });
    expect(prompts.notices[0]!.text).toContain('photo.json');
    expect(own()).toEqual([]);
  });

  it('asks before an import changes one that is there', async () => {
    let isMeant = false;
    const { prompts } = await openPage('scripts', { confirm: () => isMeant });
    choosing({ '/tmp/say.json': fileOf({ id: SAY, label: 'Say it louder' }) });
    const importing = async () => {
      await choose(byRole('button', 'Import and export'), 'Import…');
      await settle();
    };
    await importing();
    await settles(() => expect(prompts.confirmations).toMatchObject([{ title: 'Replace “Say it”?' }]));
    expect(byId({ id: SAY })!.label).toBe('Say it');
    expect(prompts.notices).toEqual([]);

    isMeant = true;
    await importing();
    await settles(() => expect(prompts.notices).toMatchObject([{ kind: 'success', title: 'Imported 1 script' }]));
    expect(byId({ id: SAY })!.label).toBe('Say it louder');
    // It is as it is in the file now, so there is nothing to ask
    await importing();
    await settles(() => expect(prompts.notices).toHaveLength(2));
    expect(prompts.confirmations).toHaveLength(2);
  });

  it('deletes what is selected with the key for it, once the person says so', async () => {
    let isMeant = false;
    const { prompts } = await openPage('scripts', { confirm: () => isMeant });
    const mine = await answered(ask('scripts', 'add', { kind: 'action', label: 'Mine', category: 'Reach me' }));
    await row('Mine');
    byRole('tree', 'Scripts').focus();
    await press('a', { ctrlKey: true });
    await press('Delete');
    await settle();
    // What came built in stays, so it isn't spoken of
    expect(prompts.confirmations).toMatchObject([{ title: 'Delete “Mine”?', danger: true }]);
    expect(byId({ id: mine })).not.toBeNull();

    isMeant = true;
    await press('Delete');
    await settles(() => expect(byId({ id: mine })).toBeNull());
    expect(byId({ id: SAY })).not.toBeNull();
  });

  it('gives a category another name, unless all that is in it came built in', async () => {
    await openPage('scripts');
    const mine = await answered(ask('scripts', 'add', { kind: 'action', label: 'Mine', category: 'My own' }));
    const edit = async (category: string) => {
      (await row(category)).click();
      byRole('tree', 'Scripts').focus();
      await press('F2');
      await settle();
    };
    await edit('My own');
    await write(field('Name of My own'), 'Of mine');
    await press('Enter');
    await settles(() => expect(byId({ id: mine })!.category).toBe('Of mine'));

    await edit('Reach me');
    expect(document.activeElement).toBe(byRole('tree', 'Scripts'));
  });
});

describe('a script', () => {
  it('is changed over the one that came built in, compared with it, and reset', async () => {
    const { prompts } = await openPage('scripts', { confirm: true });
    await open('Say it');
    await write(field('Code of Say it'), "return 'Mine';");
    byRole('button', 'Save').click();
    await settles(() => expect(byId({ id: SAY })).toMatchObject({ origin: 'edited', code: "return 'Mine';" }));

    await settles(() => expect(page()).toContain('Edited'));
    byRole('button', 'Changes').click();
    await settle();
    expect(byRole('group', 'Your changes').querySelector('pre')!.textContent).toBe(SAY_CODE);
    expect(field('Your changes: after').value).toBe("return 'Mine';");

    await choose(byRole('button', 'More actions'), 'Reset…');
    expect(prompts.confirmations).toMatchObject([{ title: 'Reset “Say it”?', danger: true }]);
    await settles(() => expect(byId({ id: SAY })).toMatchObject({ origin: 'shipped', code: SAY_CODE }));
    await settles(() => expect(field('Code of Say it').value).toBe(SAY_CODE));
  });

  it('keeps what was typed while it is being saved', async () => {
    await openPage('scripts');
    const id = await answered(ask('scripts', 'add', { kind: 'action', label: 'Mine' }));
    await open('Mine');
    await write(field('Code of Mine'), 'return 1;');
    byRole('button', 'Save').click();
    await write(field('Code of Mine'), 'return 12;');
    await settles(() => expect(byId({ id })!.code).toBe('return 1;'));
    await settle();
    expect(field('Code of Mine').value).toBe('return 12;');
    byRole('button', 'Save').click();
    await settles(() => expect(byId({ id })!.code).toBe('return 12;'));
  });

  it('runs as it stands on the page, and says what came of it', async () => {
    await openPage('scripts');
    await open('Say it');
    await write(field('Code of Say it'), "if (params.words === 'no') throw new Error('I won’t');\nreturn params.words + '!';");
    // It asks for what it takes, and doesn't run without
    byRole('button', 'Run').click();
    await settle();
    expect(document.activeElement).toBe(field('Words'));
    expect(page()).not.toContain('Done');

    await write(field('Words'), 'Hello');
    await press('Enter', { ctrlKey: true });
    await settles(() => expect(page()).toMatch(/Done after .*Hello!/));
    await write(field('Words'), 'no');
    await press('Enter', { ctrlKey: true });
    await settles(() => expect(page()).toMatch(/Failed after .*I won’t.*line 1/));
    expect(byId({ id: SAY })).toMatchObject({ origin: 'shipped' });
  });
});

describe('what the palette lists', () => {
  it('is done by the page, all of it, while a script is open', async () => {
    // The person chooses no file and no folder
    Object.assign(window, { electronAPI: { fileUtils: { selectPath: async () => [], selectDirectory: async () => null } } });
    const { shell } = await openPage('scripts');
    for (const { event, title } of palette) {
      shell.sendToSurface('scripts', { type: 'PAGE.GO', name: 'Script', params: { id: SAY } });
      await settles(() => expect(field('Name').value).toBe('Say it'));
      shell.sendToSurface('scripts', event);
      await settles(() => expect(shell.readSurface<{ command?: unknown }>('scripts').data.command, title).toBeUndefined());
      // What was made opens once it is there, which could be over what the next turn has opened
      if (title.startsWith('New ')) await settles(() => expect(field('Name').value).toBe(title));
    }
  });

  it('makes a script while another is open, which keeps what was changed in it', async () => {
    const { shell } = await openPage('scripts');
    await open('Say it');
    await write(field('Name'), 'Say it loud');
    shell.sendToSurface('scripts', { type: 'PAGE.RUN', name: 'new-prompt' });
    await settles(() => expect(field('Name').value).toBe('New prompt'));
    await settles(() => expect(document.activeElement).toBe(field('Name')));
    shell.sendToSurface('scripts', { type: 'NAVIGATE_BACK' });
    await settles(() => expect(field('Name').value).toBe('Say it loud'));
    expect(byId({ id: SAY })).toMatchObject({ origin: 'shipped' });
  });
});
