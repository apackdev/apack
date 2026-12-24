// The Flows page as a person uses it, over the backend it has in the app
import { choose, openPage, write } from '../../_support/flows-window.ts';
import { defineFeature, definePack, object, type FlowDocument, type FlowStep } from '@apackdev/sdk/define';
import { settles } from '@apackdev/sdk/testing';
import { byRole, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import { registerPack, unregisterPack } from '@apackdev/testing/harness';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flowFile } from '#features/flows/model/transfer.ts';
import { all, byId } from '#features/flows/views.ts';
import { flows } from '#features/flows/services.ts';
import { ask } from '#generated/events.ts';
import { settingsOf } from '#generated/settings.ts';
import { answered } from '../../_support/asks.ts';

const ANSWER = 'my-pack/answer';
const code = (id: string, text: string): FlowStep => ({ id, type: 'action', code: text });
const document = (label: string, ...steps: FlowStep[]): FlowDocument => ({
  label,
  triggers: [{ id: 'start', on: { event: 'door.rang' }, steps }],
});

const door = defineFeature({ description: 'The door', flowEvents: { 'door.rang': object({}, { label: 'Someone rang' }) } });
beforeEach(() =>
  registerPack(
    definePack({ id: 'my-pack', name: 'My pack', features: { door }, flows: [{ id: 'answer', ...document('Answer the door') }] }),
  ),
);
afterEach(() => {
  vi.restoreAllMocks();
  unmountAll();
  unregisterPack('my-pack');
  delete (window as { electronAPI?: unknown }).electronAPI;
});

const page = () => window.document.body.textContent!.replace(/\s+/g, ' ');
const row = (label: string) =>
  settles(() => {
    const found = [...window.document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((item) => item.textContent!.includes(label));
    if (!found) throw new Error(`No row says ${label}: ${page()}`);
    return found;
  });
const add = (...made: Parameters<typeof document>) => answered(ask('flows', 'add', { document: document(...made) }));

describe('the list of flows', () => {
  it('says what starts each and how it last went, and turns it on', async () => {
    await openPage('flows');
    await add('Broken', code('read', 'return params.event.by.name;'));
    expect((await row('Answer the door')).textContent).toContain('Someone rang');
    for (const label of ['Answer the door', 'Broken']) {
      await row(label);
      byRole('switch', `${label} starts by itself`).click();
    }
    await settles(() => expect(all().filter(({ enabled }) => enabled)).toHaveLength(2));

    // The engine hears of a flow that was turned on a moment later
    await settles(() => {
      flows.emit('door.rang', {});
      expect(page()).toMatch(/Answer the door.*just now.*Broken.*just now/);
    });
    const [answered, broken] = [await row('Answer the door'), await row('Broken')];
    await settles(() => {
      expect(answered.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('Done');
      expect(broken.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('Failed');
    });
    expect(broken.querySelector('[role="img"]')!.getAttribute('aria-description')).toContain("reading 'name'");
  });

  it('says which file it could not read, and why, and takes in none of them', async () => {
    const { prompts } = await openPage('flows');
    const files: Record<string, string> = {
      '/tmp/greet.json': flowFile({ id: 'Flow-greet', ...document('Greet') }),
      '/tmp/photo.json': 'GIF89a',
    };
    const fileUtils = { selectPath: async () => Object.keys(files), readFile: async (path: string) => files[path] };
    Object.assign(window, { electronAPI: { fileUtils } });
    await choose(byRole('button', 'Pause, import and export'), 'Import…');
    await settles(() => expect(prompts.notices).toHaveLength(1));
    expect(prompts.notices[0]).toMatchObject({ kind: 'error', title: 'Nothing was imported' });
    expect(prompts.notices[0]!.text).toContain('photo.json');
    expect(all().filter(({ origin }) => origin === 'own')).toEqual([]);
  });

  it('deletes and resets what is selected with the key for it, once the person says so', async () => {
    const { prompts } = await openPage('flows', { confirm: true });
    const mine = await add('Mine');
    await answered(ask('flows', 'rename', { id: ANSWER, label: 'Answer it' }));
    await row('Mine');
    await row('Answer it');
    byRole('tree', 'Flows').focus();
    await press('a', { ctrlKey: true });
    await press('Delete');
    await settles(() => expect(byId({ id: mine })).toBeNull());
    expect(prompts.confirmations).toMatchObject([{ title: 'Delete “Mine” and reset “Answer it”?', danger: true }]);
    expect(byId({ id: ANSWER })).toMatchObject({ origin: 'shipped', label: 'Answer the door' });
  });

  it('gives one another name where it stands', async () => {
    await openPage('flows');
    (await row('Answer the door')).focus();
    byRole('tree', 'Flows').focus();
    await press('F2');
    await settle();
    await write(byRole('textbox', 'Name of Answer the door'), 'Answer it');
    await press('Enter');
    await settles(() => expect(byId({ id: ANSWER })).toMatchObject({ origin: 'edited', label: 'Answer it' }));
  });

  it('pauses them all, says so for as long as they are, and has them go on', async () => {
    await openPage('flows');
    await choose(byRole('button', 'Pause, import and export'), 'Pause all flows');
    await settles(() => expect(page()).toContain('All flows are paused'));
    expect(settingsOf('flows').get().isPaused).toBe(true);
    byRole('button', 'Resume').click();
    await settles(() => expect(page()).not.toContain('All flows are paused'));
    expect(settingsOf('flows').get().isPaused).toBe(false);
  });
});

describe('what the flows did', () => {
  const runNow = (flow: FlowDocument & { id: string }) =>
    answered(ask('flows', 'runNow', { flow, trigger: 'start', payload: { by: 'Ana' } }));
  const runRow = (label: string) =>
    settles(() => {
      const found = [...window.document.querySelectorAll('li')].find((item) => item.textContent!.includes(label));
      if (!found) throw new Error(`No run of ${label}: ${page()}`);
      return found;
    });
  const stateOf = (item: Element) => item.querySelector('[role="img"]')!.getAttribute('aria-label');

  it('is shown as it goes on, and a run can be stopped', async () => {
    await openPage('flows');
    await runNow({ id: ANSWER, ...document('Answer the door', code('wait', 'await new Promise(() => {});')) });
    byRole('radio', 'Runs').click();
    const slow = await runRow('Answer the door');
    expect(slow.textContent).toContain('Run by hand');
    expect(stateOf(slow)).toBe('Running');
    byRole('button', 'Stop Answer the door').click();
    await settles(() => expect(stateOf(slow)).toBe('Stopped'));

    // Another one comes while the page is open
    await runNow({ id: ANSWER, ...document('Answer it again', code('say', 'return 1;')) });
    await settles(async () => expect(stateOf(await runRow('Answer it again'))).toBe('Done'));
  });

  it('is opened to the step that failed, and every other can be looked at', async () => {
    await openPage('flows');
    const steps = [
      { ...code('count', 'return { rings: params.event.by.length };'), label: 'Count the rings' },
      { ...code('open', "throw new Error('The door is locked');"), label: 'Open the door' },
    ];
    await runNow({ id: ANSWER, ...document('Answer the door', ...steps) });
    byRole('radio', 'Runs').click();
    (await runRow('Answer the door')).querySelector('button')!.click();
    await settles(() => expect(window.document.querySelector('[role="alert"]')?.textContent).toContain('The door is locked (line 1)'));

    const taken = byRole('tree', 'Steps').querySelectorAll<HTMLElement>('[role="treeitem"]');
    expect([...taken].map((item) => item.textContent!.match(/[a-z ]+/i)![0])).toEqual([
      'Answer the door',
      'Count the rings',
      'Open the door',
    ]);
    expect(taken[2]!.getAttribute('aria-selected')).toBe('true');
    taken[1]!.click();
    await settle();
    expect(page()).toMatch(/It answered.*rings\s*3/);
    taken[0]!.click();
    await settle();
    expect(page()).toMatch(/What happened.*by\s*"Ana"/);
  });

  it('is gone through with the keys, and left with Escape for where it stands among the others', async () => {
    await openPage('flows');
    const focused = () => window.document.activeElement!;
    for (const label of ['First', 'Second']) {
      await runNow({ id: ANSWER, ...document(label, { ...code('count', 'return { rings: 3 };'), label: 'Count the rings' }) });
    }
    byRole('radio', 'Runs').click();
    (await runRow('First')).querySelector('button')!.focus();
    await press('Enter');
    await settles(() => expect(focused()).toBe(byRole('tree', 'Steps')));
    await press('ArrowDown');
    await settles(() => expect(page()).toMatch(/It answered.*rings\s*3/));
    await press('Escape');
    await settles(() => expect(focused().textContent).toContain('First'));
    expect(window.document.querySelector('[role="tree"][aria-label="Steps"]')).toBeNull();
  });

  it('needs the person until they have opened the run that failed', async () => {
    vi.spyOn(window.document, 'hasFocus').mockReturnValue(true);
    const { app } = await openPage('flows');
    const attention = app.watchView('flows', 'attention');
    const id = await add('Broken', code('read', 'return params.event.by.name;'));
    await answered(ask('flows', 'setEnabled', { id, enabled: true }));
    await settles(() => {
      flows.emit('door.rang', {});
      expect(attention.updates.at(-1)).toMatchObject({ value: [{ title: 'Broken' }] });
    });
    byRole('radio', 'Runs').click();
    const failed = await runRow('Broken');
    expect(failed.textContent).toContain('Someone rang');
    expect(attention.updates.at(-1)).toMatchObject({ value: [{ title: 'Broken' }] });
    failed.querySelector('button')!.click();
    await settles(() => expect(attention.updates.at(-1)).toMatchObject({ value: [] }));
    attention.stop();
  });
});
