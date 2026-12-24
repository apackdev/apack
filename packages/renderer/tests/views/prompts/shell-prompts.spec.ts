// `notify`, `confirm` and `ask` as a pack calls them, over what the window draws for them
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { ask, confirm, noticesCorner, notify } from '@apackdev/sdk/fe';
import { byRole, mount, press, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { windowPrompts } from '@/runtime/prompts';
import ShellPrompts from '@/views/prompts/ShellPrompts.vue';

let stopHost: () => void;
beforeAll(() => {
  stopHost = startFeTestRuntime({ prompts: windowPrompts });
});
afterAll(() => stopHost());

let opener: HTMLElement;
beforeEach(async () => {
  opener = document.body.appendChild(document.createElement('button'));
  opener.focus();
  await mount(ShellPrompts);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  unmountAll();
  for (const notice of windowPrompts.notices.slice()) windowPrompts.dismiss(notice);
});

const focused = () => document.activeElement;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]')!;
const named = (attribute: string) => document.getElementById(dialog().getAttribute(attribute)!)?.textContent?.trim();

async function write(name: string, value: string) {
  const field = byRole('textbox', name) as HTMLInputElement;
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
  return field;
}

describe('confirm', () => {
  it('asks in an alert dialog named by its title, and answers whether the action was chosen', async () => {
    const answer = confirm({ title: 'Install the update?', text: 'The app restarts.', action: 'Install' });
    await settle();
    expect(dialog().getAttribute('role')).toBe('alertdialog');
    expect(named('aria-labelledby')).toBe('Install the update?');
    expect(named('aria-describedby')).toBe('The app restarts.');
    expect(focused()).toBe(byRole('button', 'Install'));
    await press('Enter');
    await expect(answer).resolves.toBe(true);
    await settle();
    expect(dialog()).toBeNull();
    expect(focused()).toBe(opener);
  });

  it.each([['Escape', () => press('Escape')] as const, ['Cancel', async () => byRole('button', 'Cancel').click()] as const])(
    'answers no to %s',
    async (_way, backOut) => {
      const answer = confirm({ title: 'Install the update?', action: 'Install' });
      await settle();
      await backOut();
      await expect(answer).resolves.toBe(false);
    },
  );

  it('starts on Cancel when the action can’t be taken back, so that Enter alone does nothing', async () => {
    const answer = confirm({ title: 'Delete the note?', action: 'Delete', danger: true });
    await settle();
    await press('Enter');
    await expect(answer).resolves.toBe(false);
  });
});

it('answers no to what can be done instead of the action, and does that', async () => {
  const heard: string[] = [];
  const answer = confirm({
    title: 'Erase everything?',
    action: 'Erase',
    danger: true,
    instead: { label: 'Back up first', run: () => void heard.push('backs up') },
  });
  void answer.then((isChosen) => heard.push(`answered ${isChosen}`));
  await settle();
  byRole('button', 'Back up first').click();
  await settle();
  expect(heard).toEqual(['backs up', 'answered false']);
  expect(dialog()).toBeNull();
  expect(focused()).toBe(opener);
});

describe('ask', () => {
  it('starts from the value it is given, selected, and answers what was written without the space around it', async () => {
    const answer = ask({ title: 'Rename the note', label: 'Name', value: 'Groceries', action: 'Rename' });
    await settle();
    const field = byRole('textbox', 'Name') as HTMLInputElement;
    expect(focused()).toBe(field);
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(['Groceries', 0, 9]);
    await write('Name', '  Shopping ');
    dialog().querySelector('form')!.requestSubmit();
    await expect(answer).resolves.toBe('Shopping');
  });

  it('names the field after the question where it has no name of its own, and answers nothing to Escape', async () => {
    const answer = ask({ title: 'Name the folder', action: 'Create' });
    await settle();
    expect(focused()).toBe(byRole('textbox', 'Name the folder'));
    await press('Escape');
    await expect(answer).resolves.toBeUndefined();
  });

  it('waits for an answer that can be given, and says what is wrong with one that can’t', async () => {
    const answered = vi.fn();
    const validate = (name: string) => (name === 'Taken' ? 'There is a folder of that name' : undefined);
    void ask({ title: 'Name the folder', action: 'Create', validate }).then(answered);
    await settle();
    const create = byRole('button', 'Create') as HTMLButtonElement;
    const problem = () => document.getElementById(byRole('textbox', 'Name the folder').getAttribute('aria-describedby') ?? '');
    const send = async () => {
      dialog().querySelector('form')!.requestSubmit();
      await settle();
    };

    expect(create.disabled).toBe(true);
    await write('Name the folder', '   ');
    await send();
    expect(problem()).toBeNull();
    await write('Name the folder', 'Taken');
    await send();
    expect(problem()?.textContent).toContain('There is a folder of that name');
    expect(answered).not.toHaveBeenCalled();
    await write('Name the folder', 'Free');
    await send();
    expect(answered).toHaveBeenCalledExactlyOnceWith('Free');
  });
});

it('starts each question anew, so that a second Enter does not answer one that destroys something', async () => {
  void confirm({ title: 'Install the update?', action: 'Install' });
  const removed = confirm({ title: 'Delete the note?', action: 'Delete', danger: true });
  await settle();
  await press('Enter');
  await settle();
  expect(focused()).toBe(byRole('button', 'Cancel'));
  await press('Enter');
  await expect(removed).resolves.toBe(false);
  await settle();
});

it('asks one after the other, and gives the focus back after the last', async () => {
  const removed = confirm({ title: 'Delete the note?', action: 'Delete' });
  const folder = ask({ title: 'Name the folder', value: 'Work', action: 'Create' });
  const tag = ask({ title: 'Name the tag', action: 'Create' });
  await settle();
  expect(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).toHaveLength(1);
  await press('Enter');
  await expect(removed).resolves.toBe(true);
  await settle();
  expect(focused()).toBe(byRole('textbox', 'Name the folder'));
  dialog().querySelector('form')!.requestSubmit();
  await expect(folder).resolves.toBe('Work');
  await settle();
  expect(focused()).toBe(byRole('textbox', 'Name the tag'));
  expect((focused() as HTMLInputElement).value).toBe('');
  await press('Escape');
  await expect(tag).resolves.toBeUndefined();
  await settle();
  expect(focused()).toBe(opener);
});

it('gives the focus to the list whose row it was asked from, once the row is gone', async () => {
  const list = document.body.appendChild(document.createElement('ul'));
  list.tabIndex = 0;
  const row = list.appendChild(document.createElement('li'));
  row.append(opener);
  opener.focus();
  const removed = confirm({ title: 'Delete the note?', action: 'Delete' });
  await settle();
  row.remove();
  await press('Enter');
  await expect(removed).resolves.toBe(true);
  await settle();
  expect(focused()).toBe(list);
});

describe('while something is drawn over every dialog', () => {
  const shell = reactive({ covered: true });
  beforeEach(async () => {
    unmountAll();
    opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    shell.covered = true;
    await mount(ShellPrompts, shell);
  });

  it('asks nothing until it goes, and leaves a question that is open as it is', async () => {
    const folder = ask({ title: 'Name the folder', action: 'Create' });
    const tag = ask({ title: 'Name the tag', action: 'Create' });
    await settle();
    expect(dialog()).toBeNull();
    shell.covered = false;
    await settle();
    await write('Name the folder', 'Work');

    shell.covered = true;
    await settle();
    expect((byRole('textbox', 'Name the folder') as HTMLInputElement).value).toBe('Work');
    dialog().querySelector('form')!.requestSubmit();
    await expect(folder).resolves.toBe('Work');
    await settle();
    expect(dialog()).toBeNull();

    shell.covered = false;
    await settle();
    await press('Escape');
    await expect(tag).resolves.toBeUndefined();
  });

  it('keeps what it tells until it was there to be seen', async () => {
    vi.useFakeTimers();
    notify({ kind: 'info', title: 'Synced' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(windowPrompts.notices).toHaveLength(1);
    shell.covered = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(windowPrompts.notices).toHaveLength(0);
  });
});

describe('notify', () => {
  const shown = () => [...document.querySelectorAll('section[aria-live] p')].map((line) => line.textContent!.trim());
  const pass = async (milliseconds: number) => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  };

  it('says it where a screen reader hears it, and goes away by itself, what went wrong later than what went well', async () => {
    vi.useFakeTimers();
    notify({ kind: 'success', title: 'Exported', text: '12 notes' });
    notify({ kind: 'error', title: 'Couldn’t import' });
    await pass(0);
    expect(shown()).toEqual(['Exported', '12 notes', 'Error: Couldn’t import']);
    await pass(5_000);
    expect(windowPrompts.notices.map(({ title }) => title)).toEqual(['Couldn’t import']);
    await pass(5_000);
    expect(windowPrompts.notices).toEqual([]);
  });

  it('stays while someone is at it, and for the rest of its time after', async () => {
    vi.useFakeTimers();
    notify({ kind: 'info', title: 'Synced' });
    await pass(4_000);
    const area = document.querySelector('section[aria-live]')!.parentElement!;
    area.dispatchEvent(new MouseEvent('mouseenter'));
    await pass(60_000);
    expect(windowPrompts.notices).toHaveLength(1);
    area.dispatchEvent(new MouseEvent('mouseleave'));
    await pass(999);
    expect(windowPrompts.notices).toHaveLength(1);
    await pass(1);
    expect(windowPrompts.notices).toHaveLength(0);
  });

  it('does what it offers once, and is done with', async () => {
    const run = vi.fn();
    notify({ kind: 'warning', title: 'The archive is large', action: { label: 'Show it', run } });
    await settle();
    byRole('button', 'Show it').click();
    expect(run).toHaveBeenCalledOnce();
    expect(windowPrompts.notices).toEqual([]);
  });

  it('goes before its time when whoever told it takes it away', async () => {
    const takeAway = notify({ kind: 'info', title: '“Plans” is in the trash' });
    notify({ kind: 'info', title: 'Synced' });
    takeAway();
    await settle();
    expect(shown()).toEqual(['Synced']);
    takeAway();
    expect(windowPrompts.notices, 'it is gone, and no other goes in its place').toHaveLength(1);
  });

  it('is dismissed over an open question without closing it, or taking the focus from it', async () => {
    const answered = vi.fn();
    void ask({ title: 'Name the folder', action: 'Create' }).then(answered);
    notify({ kind: 'info', title: 'Synced' });
    await settle();
    const dismiss = byRole('button', 'Dismiss');
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    dismiss.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    dismiss.dispatchEvent(down);
    dismiss.click();
    await settle();
    expect(down.defaultPrevented).toBe(true);
    expect(windowPrompts.notices).toEqual([]);
    expect(answered).not.toHaveBeenCalled();
    expect(focused()).toBe(byRole('textbox', 'Name the folder'));
    await press('Escape');
  });

  it('says which corner of the window its notices take, for a pane that is drawn over the whole of it', async () => {
    unmountAll();
    let resized = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(report: () => void) {
          resized = report;
        }
        observe() {}
        disconnect() {}
      },
    );
    // As they are laid out: each 60 high, 16 from both edges
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => {
      const height = 60 * windowPrompts.notices.length;
      return new DOMRect(innerWidth - 376, innerHeight - 16 - height, 360, height);
    });
    await mount(ShellPrompts);
    const taken = async (change: () => void) => {
      change();
      await settle();
      resized();
      return noticesCorner.value;
    };
    expect(await taken(() => {})).toBeUndefined();
    expect(await taken(() => notify({ kind: 'info', title: 'Synced' })), 'with a gap above them').toEqual({ width: 376, height: 84 });
    expect(await taken(() => notify({ kind: 'info', title: 'Exported' }))).toEqual({ width: 376, height: 144 });
    unmountAll();
    expect(noticesCorner.value, 'nothing draws them any more').toBeUndefined();
  });
});
