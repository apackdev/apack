// The editor of a flow as a person uses it, over the backend it has in the app
import { choose, openPage, write } from '../../_support/flows-window.ts';
import { defineAction, defineFeature, definePack, object, optional, text, type FlowDocument, type FlowStep } from '@apackdev/sdk/define';
import { settles } from '@apackdev/sdk/testing';
import { byRole, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import { registerPack, unregisterPack } from '@apackdev/tools/testing/harness';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { documentOf } from '#features/flows/model/items.ts';
import { palette } from '#features/flows/offers.ts';
import { runs } from '#features/flows/run/history.ts';
import { flows } from '#features/flows/services.ts';
import { all, byId } from '#features/flows/views.ts';
import { ask } from '#generated/events.ts';
import { answered } from '../../_support/asks.ts';
import { openPopover } from '../../_support/popover.ts';

const ANSWER = 'my-pack/answer';
const NOTE: FlowStep = { id: 'note', type: 'action', action: 'my-pack/note', params: { title: 'It rang' } };
const code = (id: string, text: string): FlowStep => ({ id, type: 'action', code: text });
const document = (label: string, ...steps: FlowStep[]): FlowDocument => ({
  label,
  triggers: [{ id: 'start', on: { event: 'door.rang' }, steps }],
});

const pack = definePack({
  id: 'my-pack',
  name: 'My pack',
  features: {
    door: defineFeature({
      description: 'The door',
      flowEvents: { 'door.rang': object({ by: text() }, { label: 'Someone rang' }) },
    }),
  },
  flows: [{ id: 'answer', ...document('Answer the door', NOTE) }],
  scripts: [
    defineAction({
      id: 'note',
      label: 'Take a note',
      category: 'Paper',
      params: { title: text(), body: optional(text()) },
      run: ({ params }) => ({ noted: params.title }),
    }),
  ],
});
beforeEach(() => registerPack(pack));
afterEach(() => {
  unmountAll();
  unregisterPack('my-pack');
});

const page = () => window.document.body.textContent!.replace(/\s+/g, ' ');
const field = (name: string) => byRole('textbox', name) as HTMLInputElement;
const card = (name: string) => byRole('button', name);
const focused = () => window.document.activeElement as HTMLElement;
const at = (id: string) => documentOf(byId({ id })!);
const stepsOf = (id: string) => at(id).triggers[0]!.steps;
const add = (...made: Parameters<typeof document>) => answered(ask('flows', 'add', { document: document(...made) }));

/** Opens a flow from the list */
async function open(label: string) {
  const row = await settles(() => {
    const found = [...window.document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((item) => item.textContent!.includes(label));
    if (!found) throw new Error(`No row says ${label}: ${page()}`);
    return found;
  });
  row.click();
  await settles(() => field('Name'));
  await settle();
}

/** Goes on with Tab to what is called this, which comes later on the page than where the focus is */
function tabTo(role: string, name: string): HTMLElement {
  const wanted = byRole(role, name);
  const stops = [...window.document.querySelectorAll<HTMLElement>('a[href], button, input, textarea, [tabindex]')].filter(
    (element) => element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[style*="display: none"]'),
  );
  expect(stops, `Tab stops at ${name}`).toContain(wanted);
  expect(stops.indexOf(wanted), `${name} comes after ${focused().ariaLabel ?? focused().textContent}`).toBeGreaterThan(
    stops.indexOf(focused()),
  );
  wanted.focus();
  return wanted;
}

/** What the page says each time something on it changes, until the test ends */
function watchPage(): readonly string[] {
  const drawn: string[] = [];
  const watch = new MutationObserver(() => drawn.push(page()));
  watch.observe(window.document.body, { subtree: true, childList: true, attributes: true });
  onTestFinished(() => watch.disconnect());
  return drawn;
}

/** Opens the list that has the focus, looks for something and takes what is found first */
async function pick(words: string) {
  await press(focused().getAttribute('role') === 'combobox' ? 'ArrowDown' : 'Enter');
  await settle();
  await write(focused(), words);
  await press('Enter');
  await settle();
}

describe('a flow', () => {
  it('is made with the keyboard alone: named, started by an event, with a branch and a model in it', async () => {
    await openPage('flows');
    await settles(() => byRole('button', 'New flow'));
    byRole('button', 'New flow').focus();
    await press('Enter');
    await settles(() => expect(focused()).toBe(field('Name')));
    await write(field('Name'), 'Greet Ana');

    tabTo('combobox', 'Event');
    await pick('rang');
    await press('Escape');
    await settle();
    expect(focused()).toBe(card('Someone rang'));

    tabTo('button', 'Add a step after Someone rang');
    await pick('branch');
    expect(focused().textContent).toContain('Choose a branch');
    await press('Enter');
    await settle();
    expect(focused()).toBe(field('Branch 1 name'));
    await write(field('Branch 1 name'), 'Ana');
    tabTo('combobox', 'Value to compare');
    await pick('by');
    tabTo('textbox', 'Compared with');
    await write(field('Compared with'), 'Ana');
    await press('Escape');
    await settle();

    tabTo('button', 'Add a step to Ana');
    await pick('model');
    await press('Enter');
    await settle();
    tabTo('textbox', 'What to ask');
    await write(field('What to ask'), 'Greet {{ $.event.by }}');
    await press('s', { ctrlKey: true });

    const { id } = await settles(() => all().find(({ label }) => label === 'Greet Ana') ?? expect.unreachable('It isn’t saved'));
    expect(at(id)).toEqual({
      label: 'Greet Ana',
      triggers: [
        {
          id: 'start',
          on: { event: 'door.rang' },
          steps: [
            {
              id: 'choice',
              type: 'branch',
              branches: [
                {
                  label: 'Ana',
                  when: { all: [{ path: '$.event.by', op: 'equals', value: 'Ana' }] },
                  steps: [{ id: 'answer', type: 'model', text: 'Greet {{ $.event.by }}' }],
                },
              ],
              else: [],
            },
          ],
        },
      ],
    });
    expect(all().find((flow) => flow.id === id)!.problems).toEqual([]);
  });

  it('has its name written first when it was just made, and from then on the keys go to its cards', async () => {
    const { shell } = await openPage('flows');
    await settles(() => byRole('button', 'New flow').click());
    await settles(() => expect(focused()).toBe(field('Name')));
    expect(field('Name').selectionEnd).toBe('New flow'.length);
    shell.sendToSurface('flows', { type: 'NAVIGATE_BACK' });
    await settle();
    await open('New flow');
    await settles(() => expect(focused()).toBe(card('Trigger not set')));
  });

  it('leaves the keys in what is open over the window, which would close', async () => {
    await openPage('flows');
    await add('Mine');
    const over = await openPopover();
    await open('Mine');
    expect(over.hasKeys()).toBe(true);
  });

  it('is made while another is open, which keeps what was changed in it', async () => {
    const { shell } = await openPage('flows');
    const id = await add('Mine');
    await open('Mine');
    await write(field('Name'), 'Mine too');
    shell.sendToSurface('flows', { type: 'PAGE.RUN', name: 'new-flow' });
    await settles(() => expect(field('Name').value).toBe('New flow'));
    await settles(() => expect(focused()).toBe(field('Name')));
    shell.sendToSurface('flows', { type: 'NAVIGATE_BACK' });
    await settles(() => expect(field('Name').value).toBe('Mine too'));
    expect(at(id).label).toBe('Mine');
  });

  it('keeps what was typed while it is being saved', async () => {
    await openPage('flows');
    const id = await add('Mine');
    await open('Mine');
    await write(field('Name'), 'Mine too');
    byRole('button', 'Save').click();
    await write(field('Name'), 'Mine still');
    await settles(() => expect(at(id).label).toBe('Mine too'));
    await settle();
    expect(field('Name').value).toBe('Mine still');
    byRole('button', 'Save').click();
    await settles(() => expect(at(id).label).toBe('Mine still'));
  });

  it('says nothing of somebody else while it is being saved, though what is stored is newer before the answer', async () => {
    await openPage('flows');
    const id = await add('Mine');
    await open('Mine');
    const drawn = watchPage();

    await write(field('Name'), 'Mine too');
    byRole('button', 'Save').click();
    await settles(() => expect(at(id).label).toBe('Mine too'));
    await settles(() => expect(byRole('button', 'Save').ariaBusy).not.toBe('true'));
    // And once more, with something typed before the answer
    await write(field('Name'), 'Mine still');
    byRole('button', 'Save').click();
    await write(field('Name'), 'Mine at last');
    await settles(() => expect(at(id).label).toBe('Mine still'));
    await settles(() => expect(byRole('button', 'Save')).toMatchObject({ ariaBusy: null, disabled: false }));

    expect(drawn).not.toEqual([]);
    expect(drawn.filter((page) => page.includes('changed somewhere else'))).toEqual([]);
  });

  it('that somebody else changed meanwhile is saved over that, or given up for it, as the person says', async () => {
    await openPage('flows');
    const id = await add('Mine');
    await open('Mine');
    const theirs = async (label: string) => {
      await answered(ask('flows', 'save', { id, document: document(label), revision: byId({ id })!.revision }));
      await settles(() => expect(page()).toContain('This flow was changed somewhere else'));
    };

    await write(field('Name'), 'Ours');
    await theirs('Theirs');
    expect(byRole('button', 'Save')).toHaveProperty('disabled', true);
    const drawn = watchPage();
    await press('s', { ctrlKey: true });
    await settle();
    expect(drawn.filter((page) => !page.includes('This flow was changed somewhere else'))).toEqual([]);
    expect(at(id).label).toBe('Theirs');
    byRole('button', 'Compare').click();
    await settle();
    expect(window.document.querySelector('pre')!.textContent).toContain('"label": "Theirs"');
    byRole('button', 'Keep mine').click();
    await settle();
    expect(field('Name').value).toBe('Ours');
    byRole('button', 'Save').click();
    await settles(() => expect(at(id).label).toBe('Ours'));

    await write(field('Name'), 'Ours again');
    await theirs('Theirs again');
    byRole('button', 'Use saved version').click();
    await settle();
    expect(field('Name').value).toBe('Theirs again');
    expect(page()).not.toContain('This flow was changed somewhere else');
    expect(at(id).label).toBe('Theirs again');
  });

  it('is saved as it is turned on, so what starts is what is on the screen', async () => {
    await openPage('flows');
    const id = await add('Mine');
    await open('Mine');
    await write(field('Name'), 'Mine too');
    byRole('switch', 'Enabled').click();
    await settles(() => expect(byId({ id })).toMatchObject({ label: 'Mine too', enabled: true }));
  });

  it('of a pack is changed, compared with what the pack ships, and made that again', async () => {
    const { prompts } = await openPage('flows', { confirm: true });
    await open('Answer the door');
    await write(field('Name'), 'Answer it');
    await press('s', { ctrlKey: true });
    await settles(() => expect(byId({ id: ANSWER })).toMatchObject({ origin: 'edited', label: 'Answer it' }));
    await settles(() => byRole('button', 'Changes').click());
    await settle();
    expect(window.document.querySelector('pre')!.textContent).toContain('"label": "Answer the door"');
    expect(field('Compared with the built-in version: after').value).toContain('"label": "Answer it"');
    byRole('button', 'Back to steps').click();

    await choose(byRole('button', 'More actions'), 'Reset…');
    await settles(() => expect(byId({ id: ANSWER })).toMatchObject({ origin: 'shipped' }));
    expect(prompts.confirmations).toHaveLength(1);
    await settles(() => expect(field('Name').value).toBe('Answer the door'));
  });
});

describe('what the palette lists', () => {
  afterEach(() => delete (window as { electronAPI?: unknown }).electronAPI);

  it('is done by the page, all of it, while a flow is open', async () => {
    // The person chooses no file and no folder
    Object.assign(window, { electronAPI: { fileUtils: { selectPath: async () => [], selectDirectory: async () => null } } });
    const { shell } = await openPage('flows');
    const id = await add('Mine', NOTE);
    for (const { event, title } of palette) {
      shell.sendToSurface('flows', { type: 'OPEN_ENTITY', id });
      await settles(() => expect(field('Name').value).toBe('Mine'));
      shell.sendToSurface('flows', event);
      await settles(() => expect(shell.readSurface<{ command?: unknown }>('flows').data.command, title).toBeUndefined());
      // What was made opens once it is there, which could be over what the next turn has opened
      if (title.startsWith('New ')) await settles(() => expect(field('Name').value).toBe(title));
    }
  });
});

describe('the steps', () => {
  const names = () => [...window.document.querySelectorAll('[aria-keyshortcuts] .text-fg')].map((name) => name.textContent);

  it('are moved, copied, deleted and brought back with the keys', async () => {
    await openPage('flows');
    const id = await add('Mine', { ...code('one', '1;'), label: 'One' }, { ...code('two', '2;'), label: 'Two' });
    await open('Mine');
    expect(names()).toEqual(['Someone rang', 'One', 'Two']);
    // The arrows begin at the trigger
    await press('ArrowDown');
    await settle();
    expect(focused().textContent).toContain('One');
    await press('ArrowDown', { altKey: true });
    await settle();
    expect(names()).toEqual(['Someone rang', 'Two', 'One']);
    expect(focused().textContent).toContain('One');
    await press('d', { ctrlKey: true });
    await settle();
    expect(names()).toEqual(['Someone rang', 'Two', 'One', 'One']);
    await press('Delete');
    await settle();
    await press('Delete');
    await settle();
    expect(names()).toEqual(['Someone rang', 'Two']);
    expect(focused().textContent).toContain('Two');

    await press('z', { ctrlKey: true });
    await press('z', { ctrlKey: true });
    await press('z', { ctrlKey: true });
    await settle();
    expect(names()).toEqual(['Someone rang', 'Two', 'One']);
    await press('z', { ctrlKey: true, shiftKey: true });
    await settle();
    expect(names()).toEqual(['Someone rang', 'Two', 'One', 'One']);
    await press('s', { ctrlKey: true });
    await settles(() => expect(stepsOf(id).map((step) => step.id)).toEqual(['two', 'one', 'one-2']));
  });

  it('are moved from their menu too, which goes on with the one that was', async () => {
    await openPage('flows');
    await add('Mine', { ...code('one', '1;'), label: 'One' }, NOTE);
    await open('Mine');
    card('Take a noteIt rang').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    await settle();
    // Its name goes on with its shortcut
    [...window.document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((row) => row.textContent!.includes('Move up'))!.click();
    await settle();
    expect(names()).toEqual(['Someone rang', 'Take a note', 'One']);
    expect(focused()).toBe(card('Take a noteIt rang'));
    expect(field('Title').value).toBe('It rang');
  });

  it('say what keeps them from working, until it is said', async () => {
    await openPage('flows');
    await add('Mine', { id: 'note', type: 'action', action: 'my-pack/note' });
    await open('Mine');
    const problem = () => window.document.querySelector('[role="img"][aria-label*="is required"]')?.getAttribute('aria-label');
    expect(problem()).toBe('"Title" is required');
    card('Take a note').click();
    await settle();
    expect(page()).toContain('"Title" is required');
    await write(field('Title'), 'Hello');
    expect(problem()).toBeUndefined();
    expect(page()).not.toContain('is required');
  });

  it('are left as they are by the keys that undo what is typed in a field', async () => {
    await openPage('flows');
    await add('Mine', NOTE);
    await open('Mine');
    card('Take a noteIt rang').focus();
    await press('d', { ctrlKey: true });
    await settle();
    field('Name').focus();
    await press('z', { ctrlKey: true });
    await settle();
    expect(names()).toEqual(['Someone rang', 'Take a note', 'Take a note']);
    card('Someone rang').focus();
    await press('z', { ctrlKey: true });
    await settle();
    expect(names()).toEqual(['Someone rang', 'Take a note']);
  });

  it('are given what happened, by name: alone, among words, and with something else where it is missing', async () => {
    await openPage('flows');
    const id = await add('Mine', { ...NOTE, params: { title: 'From !' } });
    await open('Mine');
    card('Take a noteFrom !').click();
    await settle();
    // Into the words, where the cursor is
    field('Title').focus();
    field('Title').setSelectionRange(5, 5);
    byRole('button', 'Use data from an earlier step for Title').focus();
    await pick('by');
    expect(field('Title').value).toBe('From {{ $.event.by }}!');

    byRole('button', 'Use data from an earlier step for Body').focus();
    await pick('by');
    expect(byRole('combobox', 'Body').textContent).toContain('By');
    byRole('button', 'Actions for Body').click();
    await settle();
    byRole('menuitemcheckbox', 'Use another value if missing').click();
    await settle();
    await write(field('If missing'), 'nobody');
    await press('s', { ctrlKey: true });
    const [kept] = await settles(() => {
      expect(stepsOf(id)[0]).toHaveProperty('fallbacks');
      return stepsOf(id);
    });
    expect(kept).toEqual({ ...NOTE, params: { title: 'From {{ $.event.by }}!', body: '$.event.by' }, fallbacks: { body: 'nobody' } });
  });
});

describe('running it', () => {
  it('shows on each card what became of it, as the flow is on the screen', async () => {
    await openPage('flows');
    const id = await add('Mine', NOTE, code('fail', "throw new Error('No ' + params.event.by);"));
    await open('Mine');
    card('Take a noteIt rang').click();
    await settle();
    await write(field('Title'), '$.event.by');
    byRole('button', 'Run now').click();
    // It asks what happened, with a sample of it to begin from
    await settles(() => expect(field('By').value).toBe('By'));
    await write(field('By'), 'Ana');
    byRole('button', 'Run').click();

    await settles(() => expect(page()).toMatch(/Failed.*Run code: No Ana \(line 1\)/));
    const states = [...window.document.querySelectorAll('[aria-keyshortcuts] [role="img"]')].map((state) =>
      state.getAttribute('aria-label'),
    );
    expect(states).toEqual(['Done', 'Failed']);
    expect(page()).toMatch(/noted: Ana.*No Ana \(line 1\)/);
    // What the chosen step answered is beside it, and its form is a press away
    expect(page()).toMatch(/Output.*noted\s*"Ana"/);
    byRole('radio', 'Step').click();
    await settle();
    expect(byRole('combobox', 'Title')).toBeTruthy();
    expect(at(id).triggers[0]!.steps[0]).toEqual(NOTE);

    // The next time it begins from what it was the last time
    byRole('button', 'Run now').click();
    await settles(() => expect(field('By').value).toBe('Ana'));
  });

  it('asks nothing of a flow that reads nothing, and is stopped', async () => {
    await openPage('flows');
    // Its card shows the first line of it, which is not what it says as it runs
    await add('Mine', code('wait', "// Until it is stopped\nprogress('Waiting'); await new Promise(() => {});"));
    await open('Mine');
    await press('Enter', { ctrlKey: true });
    await settles(() => expect(page()).toContain('Waiting'));
    byRole('button', 'Stop').click();
    await settles(() => expect(byRole('status', page().match(/Stopped.*?Open run/)?.[0] ?? '')).toBeTruthy());
  });

  it('shows one of the runs before on the cards', async () => {
    await openPage('flows');
    const id = await add('Mine', code('count', 'return params.event.by.length;'));
    await answered(ask('flows', 'setEnabled', { id, enabled: true }));
    await settles(() => {
      flows.emit('door.rang', { by: 'Ana' });
      expect(runs({ flow: id, limit: 1 })).toHaveLength(1);
    });
    await open('Mine');
    const run = await settles(
      () => window.document.querySelector<HTMLElement>('aside li button') ?? expect.unreachable(`No run: ${page()}`),
    );
    run.click();
    await settles(() => expect(page()).toMatch(/Done Someone rang · Today.*Open run/));
    expect(window.document.querySelector('[aria-keyshortcuts] .text-fg-muted.text-xs')!.textContent).toBe('3');
    byRole('button', 'Hide run').click();
    await settle();
    expect(page()).not.toContain('Open run');
  });
});
