// The scripts of the terminals: running one, writing them, and what is kept of what somebody was writing.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { settle } from '@apackdev/sdk/testing/fe';
import RunScriptPopover from '#features/code/fe/features/terminal/RunScriptPopover.vue';
import { announced, button, focused, input, mount, press, unmountAll } from '../../../../../_support/page.ts';

type Script = { id: string; label: string; command: string };
type Props = { scripts: Script[]; save: (scripts: Script[]) => Promise<unknown> };

const ran = vi.fn<(where: 'here' | 'in a new terminal', label: string) => void>();
const copied = vi.fn<(text: string) => Promise<void>>(async () => {});

beforeEach(() => vi.stubGlobal('navigator', { clipboard: { writeText: copied } }));
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** Settings that hold these scripts, and take what is saved */
function stored(names = ['Build', 'Test', 'Lint']) {
  const props: Props = reactive({
    scripts: names.map((label) => ({ id: label, label, command: `npm run ${label.toLowerCase()}` })),
    async save(scripts) {
      props.scripts = structuredClone(scripts);
      return { status: 'saved' };
    },
  });
  return props;
}
const namesOf = ({ scripts }: Props) => scripts.map(({ label }) => label);
const isOpen = () => document.querySelector('[role="dialog"]') !== null;

/** Opens the scripts from the keyboard, over what is stored */
async function open(props: Props) {
  await mount(RunScriptPopover, {
    get scripts() {
      return props.scripts;
    },
    save: props.save,
    onRun: ({ label }: Script) => ran('here', label),
    onRunNew: ({ label }: Script) => ran('in a new terminal', label),
  });
  await openAgain();
}
async function openAgain() {
  button('Run script').focus();
  await press('Enter');
  await settle();
}

/** Opens them to be written */
async function edit(props: Props) {
  await open(props);
  await pressOn('Edit scripts');
}

async function pressOn(name: string, key = 'Enter', modifiers = {}) {
  button(name).focus();
  await press(key, modifiers);
  await settle();
}

/** Writes in a field. A browser says of the whole once the field is left, or Enter is pressed in it */
async function write(name: string, text: string, { isLeft = true } = {}) {
  const field = input(name);
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  if (isLeft) field.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
}

/** The scripts that are drawn to be written, in their order */
const shown = () => [...document.querySelectorAll('[aria-label^="Move "]')].map((grip) => grip.getAttribute('aria-label')!.slice(5));

it('runs the first with Enter alone, and closes', async () => {
  await open(stored());

  await press('Enter');
  await settle();

  expect(ran.mock.calls).toEqual([['here', 'Build']]);
  expect(isOpen()).toBe(false);
});

it('runs one in a terminal of its own, or copies its command', async () => {
  await open(stored());
  await pressOn('Copy the command of Lint');
  expect(copied).toHaveBeenCalledWith('npm run lint');

  await pressOn('Run Test in a new terminal');

  expect(ran.mock.calls).toEqual([['in a new terminal', 'Test']]);
  expect(isOpen()).toBe(false);
});

it('says how to add one where there is none', async () => {
  await open(stored([]));
  expect(document.querySelector('[role="dialog"]')!.textContent).toContain('No scripts yet. Click the pencil to add one.');
});

it('keeps a name and a command once their field is left, which keeps the focus', async () => {
  const props = stored();
  await edit(props);
  const field = input('Name of Test');

  await write('Name of Test', ' Check ');
  expect(namesOf(props)).toEqual(['Build', 'Check', 'Lint']);
  expect(document.activeElement === field, 'its row was drawn anew').toBe(true);
  await write('Command of Check', 'npm run check');

  expect(props.scripts[1]).toEqual({ id: 'Test', label: 'Check', command: 'npm run check' });
});

it('leaves one that somebody emptied as it was', async () => {
  const props = stored();
  await edit(props);
  await write('Name of Test', ' ');
  expect(input('Name of Test').value).toBe('Test');
  expect(namesOf(props)).toEqual(['Build', 'Test', 'Lint']);
});

it('drops with Escape what is being written, and closes with the next', async () => {
  const props = stored();
  await edit(props);
  await write('Name of Test', 'Che', { isLeft: false });

  await press('Escape');
  await settle();
  expect(isOpen()).toBe(true);
  expect(input('Name of Test').value).toBe('Test');
  await press('Escape');
  await settle();

  expect(isOpen()).toBe(false);
  expect(namesOf(props)).toEqual(['Build', 'Test', 'Lint']);
});

it('keeps what is being written when it closes, and opens to run them the next time', async () => {
  const props = stored();
  await edit(props);
  await write("New script's name", 'Half', { isLeft: false });
  await write('Command of Test', 'npm run check', { isLeft: false });

  await pressOn('Run script');
  expect(isOpen()).toBe(false);
  expect(props.scripts[1]!.command).toBe('npm run check');

  await openAgain();
  expect(shown(), 'they are still being written').toEqual([]);
  await pressOn('Edit scripts');
  expect(input("New script's name").value).toBe('');
});

it('adds one that has a name and a command, and is ready for the next', async () => {
  const props = stored();
  await edit(props);
  await write("New script's name", 'Start');
  expect(button('Add script').disabled).toBe(true);
  await write("New script's command", ' npm start ');

  await pressOn('Add script');

  expect(props.scripts.at(-1)).toEqual({ id: expect.any(String), label: 'Start', command: 'npm start' });
  expect(new Set(props.scripts.map(({ id }) => id)).size).toBe(4);
  expect([input("New script's name").value, input("New script's command").value]).toEqual(['', '']);
  expect(focused()).toBe("New script's name");
});

it('deletes one, after which the focus is on the next, and at last where one is added', async () => {
  const props = stored();
  await edit(props);

  await pressOn('Delete Test');
  expect([namesOf(props), focused()]).toEqual([['Build', 'Lint'], 'Delete Lint']);
  await pressOn('Delete Lint');
  expect([namesOf(props), focused()]).toEqual([['Build'], 'Delete Build']);
  await pressOn('Delete Build');
  expect([namesOf(props), focused()]).toEqual([[], "New script's name"]);
});

it('moves a script from its grip, twice in a row, and saves the order it shows', async () => {
  const props = stored();
  const saves: { answer: () => void }[] = [];
  props.save = (scripts) =>
    new Promise((resolve) => {
      saves.push({
        answer: () => {
          props.scripts = structuredClone(scripts);
          resolve({ status: 'saved' });
        },
      });
    });
  await edit(props);

  await pressOn('Move Lint', 'ArrowUp', { altKey: true });
  expect([focused(), announced()]).toEqual(['Move Lint', 'Lint, 2 of 3']);
  await press('ArrowUp', { altKey: true });
  expect(shown()).toEqual(['Lint', 'Build', 'Test']);
  expect(saves, 'the second save waits for the first').toHaveLength(1);

  saves[0]!.answer();
  await settle();
  expect(saves).toHaveLength(2);
  saves[1]!.answer();
  await settle();
  expect(namesOf(props)).toEqual(['Lint', 'Build', 'Test']);
  expect(shown()).toEqual(['Lint', 'Build', 'Test']);
});

it('shows the stored scripts again when a change is refused', async () => {
  const props = stored();
  props.save = async () => ({ status: 'refused', problems: ['It was changed elsewhere'] });
  await edit(props);

  await pressOn('Move Lint', 'ArrowUp', { altKey: true });

  expect(shown()).toEqual(['Build', 'Test', 'Lint']);
});
