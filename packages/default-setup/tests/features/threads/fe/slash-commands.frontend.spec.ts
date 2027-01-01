// A message that begins with a slash command, from the list of them that opens as the slash is typed. A page that the user wrote
// is said in the place of its name. What the app or a flow carries out goes out by its name, and what the agent has of its own as
// it was typed
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import type { AgentSkill, FoundSkills } from '#features/agents/be/provider.ts';
import type { PageCommand } from '#features/pages/views.ts';
import type { PageId } from '#features/pages/entities.ts';
import type { MessageReferences } from '#features/threads/be/types.ts';
import type { Written } from '#features/threads/fe/chat/composables/useSaying.ts';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { closeChatInput, openChatInput, type FindSkills } from '../../../_support/chat-input.ts';
import { press } from '../../../_support/page.ts';

const STYLE = { type: 'page', id: 'Document-style', label: 'Style' };
const page = (name: string, more: Partial<PageCommand> = {}): PageCommand => ({
  id: `Document-${name}` as PageId,
  name,
  content: '',
  references: [],
  ...more,
});
const PAGES = [
  page('greet'),
  page('goal', { content: 'Mine' }),
  page('new', { content: 'Mine' }),
  page('sum-up', {
    description: 'In a few lines',
    content: 'Sum up $ARGUMENTS, in this [Style](apack-ref://page/Document-style)',
    references: [STYLE],
  }),
];
const skill = (name: string, description = 'Does it'): AgentSkill => ({ name, description });
const TIDY = skill('tidy', 'Keeps a place tidy');

let said: { text: string; command?: string; references?: MessageReferences }[];
let startedAnew: number;
let findSkills: ReturnType<typeof vi.fn<FindSkills>>;
/** The folder that the agent works in where the message goes */
const folder = ref('');
let props: Record<string, unknown>;
beforeEach(async () => {
  said = [];
  startedAnew = 0;
  folder.value = '/open';
  findSkills = vi.fn<FindSkills>(async () => ({ skills: [TIDY] }));
  const say = async ({ references, ...written }: Written) => {
    said.push({ ...written, references: await references });
    return true;
  };
  props = await openChatInput(
    { say, onStartAnew: () => void startedAnew++ },
    { pages: PAGES, findSkills: (where) => findSkills(where), folder: () => folder.value },
  );
});
afterEach(closeChatInput);

const editor = () => document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!.editor!;
async function type(text: string) {
  editor().view.focus();
  editor().view.dispatch(editor().state.tr.insertText(text));
  await settle();
}
/** Opens the list of them, in a text that was emptied */
async function open() {
  editor().commands.clearContent(true);
  await settle();
  await type('/');
}
const listed = () => Array.from(document.querySelectorAll('[role="option"]'), (option) => option.textContent!.trim());
/** What is said below the list */
const note = () => document.querySelector('[role="listbox"] ~ [role="status"]')?.textContent?.trim();

describe('the list of them', () => {
  const ANOTHER = 'Start another chat in the same folder';
  const OTHERS = [
    `/new${ANOTHER}`,
    `/clear${ANOTHER}`,
    '/modelChoose the model that answers',
    '/effortChoose how much the model thinks',
    '/fastTurn fast mode on or off',
    '/planHave the agent make a plan first',
    '/permissionsChoose what the agent does without asking',
    '/goalWork until it is reached',
    '/greet',
    '/sum-upIn a few lines',
  ];

  it('has those of the chat, the app’s for the agent, the pages, and what the agent has itself, and a name that two have once', async () => {
    findSkills.mockResolvedValue({ skills: [skill('greet'), skill('clear'), TIDY, skill('goal'), skill('plan')] });
    await open();
    expect(listed()).toEqual([...OTHERS, '/tidyKeeps a place tidyClaude Code']);
    expect(note()).toBeUndefined();
    expect(findSkills.mock.calls).toEqual([[props.where]]);
  });

  it('is there before the agent has said what it has, and asks it each time that it opens, once at a time', async () => {
    const answers: ((found: FoundSkills) => void)[] = [];
    findSkills.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const answer = async (...skills: AgentSkill[]) => {
      answers.at(-1)!({ skills });
      await settle();
    };
    await open();
    expect([listed(), note()]).toEqual([OTHERS, 'Asking Claude Code for its skills…']);
    await open();
    expect(answers).toHaveLength(1);
    await answer(TIDY);
    expect([listed(), note()]).toEqual([[...OTHERS, '/tidyKeeps a place tidyClaude Code'], undefined]);

    // What it said last stands until it says it anew
    await open();
    expect(answers).toHaveLength(2);
    expect([listed(), note()]).toEqual([[...OTHERS, '/tidyKeeps a place tidyClaude Code'], undefined]);
    await answer(skill('sweep'));
    expect(listed()).toEqual([...OTHERS, '/sweepDoes itClaude Code']);
  });

  it('is of the place where the message goes, also where that becomes another while it is open', async () => {
    await open();
    const where = { agent: 'claude-code' };
    for (const other of [
      { ...where, folder: '/work' },
      { ...where, threadId: 'Thread-1' },
    ]) {
      const { promise, resolve } = Promise.withResolvers<FoundSkills>();
      findSkills.mockClear().mockReturnValue(promise);
      props.where = other;
      await settle();
      expect([listed(), note()]).toEqual([OTHERS, 'Asking Claude Code for its skills…']);
      expect(findSkills.mock.calls).toEqual([[other]]);
      resolve({ skills: [skill('sweep')] });
      await settle();
      expect(listed()).toEqual([...OTHERS, '/sweepDoes itClaude Code']);
    }
    // The mode it is in there makes no difference
    props.where = { ...where, threadId: 'Thread-1', mode: 'plan' };
    await settle();
    expect(listed()).toEqual([...OTHERS, '/sweepDoes itClaude Code']);
    expect(findSkills).toHaveBeenCalledOnce();
  });

  it('is of the folder that the agent works in there, also where that becomes another, as Code goes to one', async () => {
    await open();
    const { promise, resolve } = Promise.withResolvers<FoundSkills>();
    findSkills.mockClear().mockReturnValue(promise);
    folder.value = '/another';
    await settle();
    expect([listed(), note()]).toEqual([OTHERS, 'Asking Claude Code for its skills…']);
    expect(findSkills.mock.calls).toEqual([[props.where]]);
    resolve({ skills: [skill('sweep')] });
    await settle();
    expect(listed()).toEqual([...OTHERS, '/sweepDoes itClaude Code']);
  });

  it('has the agent be asked for as long as it is open, and not once it is closed', async () => {
    await open();
    await press('Escape');
    props.where = { agent: 'claude-code', folder: '/work' };
    await settle();
    await type(' and some words');
    expect(findSkills).toHaveBeenCalledOnce();
  });

  it('says what is missing and why', async () => {
    findSkills.mockResolvedValue({ skills: [TIDY], without: 'This folder isn’t trusted.' });
    await open();
    expect(listed()).toHaveLength(OTHERS.length + 1);
    expect(note()).toBe('This folder isn’t trusted.');
    findSkills.mockRejectedValue(new Error('It is too old. Update it with `brew upgrade it`.'));
    await open();
    expect(listed()).toEqual(OTHERS);
    expect(note()).toBe("Couldn't ask Claude Code for its skills: It is too old. Update it with brew upgrade it.");
  });
});

it('says what the page says, with what was typed after its name and with what it refers to', async () => {
  await type('/sum-up the last week');
  await press('Enter');
  const context = [{ refType: 'page', refId: 'Document-style', shortCode: '', label: 'Style' }];
  await expect
    .poll(() => said)
    .toEqual([{ text: 'Sum up the last week, in this [Style](apack-ref://page/Document-style)', references: { context } }]);
});

it.each([
  ['a page without a text', '/greet everybody', 'greet', 'everybody'],
  ['one the app has, though a page is called the same', '/goal Be short', 'goal', 'Be short'],
])('goes out by its name: %s', async (_which, typed, command, text) => {
  await type(typed);
  await press('Enter');
  await expect.poll(() => said).toEqual([{ command, text }]);
});

it.each([
  ['it is one of the agent’s own', '/tidy the *whole* kitchen'],
  ['the agent has not said yet that it has it', '/sweep the kitchen'],
  ['it is no command', '/nothing of the kind'],
])('goes out as it is written where %s', async (_when, typed) => {
  await open();
  editor().commands.setContent(typed);
  await settle();
  await press('Enter');
  await expect.poll(() => said).toEqual([{ text: typed }]);
});

const pressSend = async () => {
  const send = byRole('button', 'Send');
  send.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  await settle();
  send.click();
  await settle();
};

it('takes one that is typed in full where the message is sent by its button', async () => {
  await type('/greet');
  await pressSend();
  await expect.poll(() => said).toEqual([{ command: 'greet', text: '' }]);
  await type('/clear');
  await pressSend();
  expect([startedAnew, said.length, editor().getText()]).toEqual([1, 1, '']);
});

it('starts another chat also where the list was left on the name of that', async () => {
  await type('/clear');
  await press('Escape');
  await pressSend();
  expect([startedAnew, said, editor().getText()]).toEqual([1, [], '']);
});

it('has the one that is typed in full marked, also where the agent says only then that it has it', async () => {
  const { promise, resolve } = Promise.withResolvers<FoundSkills>();
  findSkills.mockReturnValue(promise);
  await type('/sum');
  resolve({ skills: [skill('sum')] });
  await settle();
  await press('Enter');
  expect(editor().getText()).toBe('/sum ');
});

it.each(['new', 'clear'])('starts another chat with /%s, for which what is written after it stays', async (name) => {
  await type(`/${name} Then the garden`);
  await press('Enter');
  expect([startedAnew, said, editor().getText()]).toEqual([1, [], 'Then the garden']);
  await press('Enter');
  await expect.poll(() => said).toEqual([{ text: 'Then the garden' }]);
  expect(startedAnew).toBe(1);
});
