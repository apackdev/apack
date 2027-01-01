// The block in which an agent asks the user something: how each kind of request is answered, and what it says afterwards
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import {
  byRole,
  fakePrompts,
  fakeSettings,
  mount,
  press,
  settle,
  startFeTestRuntime,
  stopFeTestRuntime,
  unmountAll,
  type FakePrompts,
} from '@apackdev/sdk/testing/fe';
import type {
  AgentRequest,
  FolderRequest,
  InputRequest,
  PermissionRequest,
  PlanRequest,
  QuestionRequest,
  RepositoryRequest,
  RequestAnswer,
} from '../../../src/features/agents/be/types.ts';
import type { Chosen } from '../../../src/features/agents/be/views.ts';
import RequestInput from '../../../src/extensions/blocks/input/RequestInput.vue';
import { CLAUDE_CODE, NOTHING_CHOSEN } from '../../_support/agent-infos.ts';

const doors = vi.hoisted(() => ({ ask: vi.fn(), sendToSurface: vi.fn(), openSurface: vi.fn() }));
const views = vi.hoisted((): Record<string, unknown> => ({}));
vi.mock('#generated/events.ts', () => doors);
vi.mock('#generated/fe.ts', async (load) => ({
  ...(await load<object>()),
  openSurface: doors.openSurface,
  useFeature: () => ({
    view: {
      waiting: () => ({ data: views.waiting }),
      agents: () => ({ data: views.agents }),
      chosen: () => ({ data: views.chosen }),
      models: () => ({ data: views.models }),
    },
  }),
}));

const selectDirectory = vi.fn<() => Promise<string | null>>();
let prompts: FakePrompts;
/** Whether the person is on the keyboard, whom a browser shows where the focus is. jsdom only guesses at that */
let isOnKeys: boolean;

beforeEach(() => {
  isOnKeys = true;
  const { matches } = Element.prototype;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector) {
    return selector === ':focus-visible' ? isOnKeys && this === document.activeElement : matches.call(this, selector);
  });
  prompts = fakePrompts();
  const projects = [
    { name: 'apack', color: '#3b82f6', directories: ['/work/apack', '/work/state'] },
    { name: 'Site', color: '#22c55e', directories: ['/work/site'] },
  ];
  startFeTestRuntime({ prompts, settings: fakeSettings({ app: { projects } }) });
  vi.stubGlobal('electronAPI', { fileUtils: { selectDirectory } });
  // Nothing is ever in view in jsdom, so a tool's input stays the text that stands in for its editor
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  doors.ask.mockResolvedValue({ ok: true, value: {} });
  views.chosen = undefined;
  views.models = { models: [] };
});
afterEach(() => {
  // A window remembers that its last request was answered with the keys, until the pointer is used
  document.dispatchEvent(new Event('pointerdown'));
  unmountAll();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  doors.ask.mockReset();
  doors.sendToSurface.mockReset();
  doors.openSurface.mockReset();
  selectDirectory.mockReset();
});

const COMMAND: PermissionRequest = {
  kind: 'permission',
  title: 'It wants to use Bash',
  about: 'npm test -- --run',
  reason: 'To see whether the fix holds',
  tool: 'Bash',
  input: { command: 'npm test -- --run', timeout: 60_000 },
  choices: [
    { id: 'allow', label: 'Allow', allows: true },
    { id: 'allow-edits', label: 'Allow all edits', allows: true, settings: { permissionMode: 'acceptEdits' } },
    { id: 'deny', label: 'Deny', allows: false },
  ],
};
const PLAN: PlanRequest = { kind: 'plan', plan: '# Move the cache', artifactId: 'Artifact-7', mode: 'edits' };
const DATABASE = {
  id: 'db',
  question: 'Which database?',
  options: [
    { id: 'pg', label: 'Postgres', description: 'A server of its own' },
    { id: 'lite', label: 'SQLite' },
  ],
};
const ONE: QuestionRequest = { kind: 'question', questions: [DATABASE] };
const SEVERAL: QuestionRequest = {
  kind: 'question',
  questions: [
    { ...DATABASE, header: 'Storage' },
    {
      id: 'parts',
      question: 'Which parts?',
      multiSelect: true,
      allowCustom: false,
      options: [
        { id: 'api', label: 'API' },
        { id: 'docs', label: 'Docs' },
      ],
    },
    { id: 'name', question: 'What is it called?', options: [] },
  ],
};
const KEYS: InputRequest = {
  kind: 'input',
  title: 'The registry needs a sign-in',
  fields: [
    { id: 'user', label: 'User', description: 'As the registry knows you', required: true },
    { id: 'token', label: 'Token', secret: true },
    {
      id: 'region',
      label: 'Region',
      options: [
        { id: 'eu', label: 'Europe' },
        { id: 'us', label: 'America' },
      ],
    },
  ],
};
const FOLDER: FolderRequest = { kind: 'folder', worktree: true };
const REPOSITORY: RepositoryRequest = {
  kind: 'repository',
  repository: '/work/site/.git',
  folder: '/work/site',
  isInRepository: true,
  names: [
    { what: 'Hook SessionStart', value: 'make check', file: '/work/site/.claude/settings.json' },
    { what: 'Server docs', value: 'KEY=*** node docs.js', file: '/work/site/.mcp.json', note: "What looks like a key isn't shown." },
  ],
  without: 'Without trust, Coder leaves out the instructions there too, for the rest of this thread.',
};

let blocks = 0;

/** What the thread's agent is set to work in */
const inMode = (mode?: string, isModeHeld = false): Chosen => ({ ...NOTHING_CHOSEN, agent: 'coder', mode, isModeHeld });

interface Shown {
  request: AgentRequest;
  threadId: string;
  messageId: string;
  blockId: string;
  answer?: RequestAnswer;
  closed?: true;
}

/** Draws a request in the chat, whose row says what becomes of it. Each has a block of its own, unless one is named */
async function show(request: AgentRequest, given: Partial<Shown> = {}) {
  const props = reactive<Shown>({ request, threadId: 'Thread-1', messageId: 'Message-1', blockId: `Block-${++blocks}`, ...given });
  views.waiting = [{ blockId: props.blockId, agent: 'coder', threadId: props.threadId }];
  views.agents = [{ ...CLAUDE_CODE, id: 'coder' }];
  views.chosen ??= inMode('plan');
  const root = await mount(RequestInput, props as unknown as Record<string, unknown>);
  return { root, props };
}

const buttons = () => [...document.querySelectorAll('button')];
const canBePressed = () => buttons().filter((button) => !button.disabled && button.getAttribute('aria-disabled') !== 'true');

/** Presses a button by its name, from the keyboard */
async function choose(name: string, role = 'button') {
  byRole(role, name).focus();
  await press('Enter');
}

/** Writes in the field that has this name, and stays in it */
async function write(name: string, text: string) {
  const field = byRole('textbox', name) as HTMLTextAreaElement;
  field.focus();
  await enter(field, text);
}

async function enter(field: HTMLInputElement | HTMLTextAreaElement, text: string) {
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}

/** Has the next answer stay on its way until the function this returns says how it went */
function holdAnswer(): (outcome: unknown) => void {
  let settled!: (outcome: unknown) => void;
  doors.ask.mockReturnValueOnce(new Promise((resolve) => (settled = resolve)));
  return settled;
}

/** What the block has answered, which is once at most */
function answered(): unknown {
  const answers = doors.ask.mock.calls.filter(([, name]) => name === 'answer');
  expect(answers.length).toBeLessThan(2);
  return answers[0]?.[2].response;
}

describe('a permission', () => {
  it('says what a choice covers for the rest of the thread, and has a screen reader say it with the choice', async () => {
    const grants = { allowedTools: ['WebFetch(domain:example.com)'], addDirs: ['/work/state'] };
    const forSession = { id: 'allow-session', label: 'Allow for session', allows: true, grants };
    await show({ ...COMMAND, choices: [COMMAND.choices[0], forSession, COMMAND.choices.at(-1)!] });
    const note = '“Allow for session” covers WebFetch(domain:example.com), /work/state for the rest of this thread.';
    const said = document.getElementById(byRole('button', 'Allow for session').getAttribute('aria-describedby')!)!;
    expect(said.textContent!.trim().replace(/\s+/g, ' ')).toBe(note);
    expect(byRole('button', 'Allow').hasAttribute('aria-describedby')).toBe(false);

    await choose('Allow for session');
    expect(answered()).toEqual({ kind: 'permission', choice: 'allow-session' });
  });

  it('says what it is for, and is given or refused by the choices of the agent', async () => {
    const { root, props } = await show(COMMAND);
    expect(root.textContent).toContain('npm test -- --run');
    expect(root.textContent).toContain('To see whether the fix holds');
    expect(buttons().map(({ textContent }) => textContent!.trim())).toEqual(expect.arrayContaining(['Allow', 'Allow all edits', 'Deny']));

    await choose('Allow');
    expect(doors.ask).toHaveBeenCalledExactlyOnceWith('agents', 'answer', {
      messageId: 'Message-1',
      blockId: props.blockId,
      response: { kind: 'permission', choice: 'allow' },
    });
  });

  it('opens all that the tool would be given', async () => {
    const { root } = await show(COMMAND);
    expect(root.textContent).not.toContain('60000');
    await choose('Everything passed to Bash (2 fields)');
    expect(root.textContent).toContain('"timeout": 60000');
  });

  it('shows the text it would write without being asked to', async () => {
    const { root } = await show({ ...COMMAND, tool: 'Write', about: '/work/a.md', input: { file_path: '/work/a.md', content: 'Hello' } });
    expect(root.textContent).toContain('Hello');
  });

  it('names the file it would write by the last name in its path, on Windows too', async () => {
    for (const file_path of ['/work/a.md', 'C:\\work\\a.md']) {
      const { root } = await show({ ...COMMAND, tool: 'Write', about: file_path, input: { file_path, content: 'Hello' } });
      const name = Array.from(root.querySelectorAll('.truncate'), (one) => one.textContent?.trim());
      expect(name).toContain('a.md');
      unmountAll();
    }
  });

  it('says what a choice changes for the turns that follow', async () => {
    await show(COMMAND);
    const note = byRole('button', 'Allow all edits').getAttribute('aria-describedby')!;
    expect(document.getElementById(note)!.textContent).toBe('“Allow all edits” also changes Mode to “Edits”.');
    expect(byRole('button', 'Allow').hasAttribute('aria-describedby')).toBe(false);
  });

  it('is refused with what to do instead, which the agent is told next', async () => {
    await show(COMMAND);
    await choose('Say what to do instead…');
    await write('What should the agent do instead?', ' Run only the parser’s specs ');
    await press('Enter');
    await settle();
    expect(answered()).toEqual({ kind: 'permission', choice: 'deny' });
    expect(doors.ask).toHaveBeenLastCalledWith('agents', 'send', {
      threadId: 'Thread-1',
      agent: 'coder',
      text: 'Run only the parser’s specs',
    });
  });

  it('gives the words back when the agent could not be told them', async () => {
    const { root } = await show(COMMAND);
    doors.ask.mockImplementation(async (_feature, name) =>
      name === 'answer' ? { ok: true, value: {} } : { ok: false, failure: { kind: 'no-agent', message: 'There is no such agent' } },
    );
    await choose('Say what to do instead…');
    await write('What should the agent do instead?', 'Use the fake');
    await press('Enter');
    await settle();
    expect(prompts.notices).toEqual([{ kind: 'error', title: "Couldn't send your instructions", text: 'There is no such agent' }]);
    expect(root.textContent).toContain('You wrote: Use the fake');
  });

  it('goes back from the words to the choices, with the focus where it was', async () => {
    await show(COMMAND);
    await choose('Say what to do instead…');
    expect(document.activeElement).toBe(byRole('textbox', 'What should the agent do instead?'));
    await press('Escape');
    expect(document.activeElement).toBe(byRole('button', 'Say what to do instead…'));
    expect(doors.ask).not.toHaveBeenCalled();
  });
});

describe('a plan', () => {
  const carriedOutIn = () => byRole('combobox', 'Mode once approved');
  const said = (name: string) =>
    byRole('button', name)
      .getAttribute('aria-describedby')
      ?.split(' ')
      .map((id) => document.getElementById(id)!.textContent!.trim());
  const MODE = 'Once approved, the agent works in the mode';
  const AFRESH = 'In a new thread, the agent starts with only the plan, not this conversation.';

  it.each([
    ['Approve', { decision: 'approve', mode: 'edits' }, [MODE]],
    ['Approve in a new thread', { decision: 'approve-afresh', mode: 'edits' }, [AFRESH, MODE]],
    ['Deny', { decision: 'deny' }, undefined],
  ])('is answered with %s, which says what comes of it', async (name, answer, notes) => {
    await show(PLAN);
    expect(said(name)).toEqual(notes);
    await choose(name);
    expect(answered()).toEqual({ kind: 'plan', ...answer });
  });

  const options = () => [...document.querySelectorAll('[role="option"]')];
  /** Looks at the modes there are, and answers what each says, and which of them can't be chosen */
  async function look() {
    carriedOutIn().focus();
    await press('Enter');
    await settle();
    const isOff = (option: Element) => option.getAttribute('aria-disabled') === 'true' || option.hasAttribute('data-disabled');
    return { offered: options().map(({ textContent }) => textContent!.trim()), off: options().map(isOff) };
  }
  /** Goes from the one that is chosen to another, and chooses that */
  async function take(...keys: string[]) {
    for (const key of [...keys, 'Enter']) {
      await press(key);
      await settle();
    }
  }

  it('is carried out in the mode that is chosen for it, among those that do not plan', async () => {
    await show(PLAN);
    expect(carriedOutIn().textContent!.trim()).toBe('Edits');
    expect(await look()).toEqual({ offered: ['Ask', 'Edits', 'Auto', 'Everything'], off: [false, false, false, false] });
    await take('ArrowUp');
    expect(carriedOutIn().textContent!.trim()).toBe('Ask');
    await choose('Approve');
    expect(answered()).toEqual({ kind: 'plan', decision: 'approve', mode: 'ask' });
  });

  it('is carried out in the one that the thread was put in while it waits', async () => {
    views.chosen = inMode('auto');
    await show(PLAN);
    expect(carriedOutIn().textContent!.trim()).toBe('Auto');
    await choose('Approve');
    expect(answered()).toEqual({ kind: 'plan', decision: 'approve', mode: 'auto' });
  });

  it.each([
    ['as the agent was set before it planned', 'plan', undefined],
    ['as the thread was set while it waits', undefined, 'edits'],
  ])('is carried out %s where that is no mode of it, unless one is chosen', async (_, now, mode) => {
    for (const isChosen of [false, true]) {
      views.chosen = inMode(now);
      await show({ ...PLAN, mode });
      expect(carriedOutIn().textContent!.trim()).toBe('Custom');
      if (isChosen) {
        expect((await look()).offered).toEqual(['Ask', 'Edits', 'Auto', 'Everything', expect.stringMatching(/^Custom/)]);
        await take('ArrowUp');
      }
      await choose('Approve');
      expect(answered()).toEqual({ kind: 'plan', decision: 'approve', ...(isChosen && { mode: 'everything' }) });
      unmountAll();
      doors.ask.mockClear();
    }
  });

  it('is carried out in no mode that the agent can not be in there, and says why', async () => {
    views.models = { models: [], withoutModes: { auto: 'Auto mode disabled by settings.' } };
    await show({ ...PLAN, mode: 'auto' });
    // It is the one in which it asks about the most, until another is chosen
    expect(carriedOutIn().textContent!.trim()).toBe('Ask');
    const { offered, off } = await look();
    expect([offered[2], off]).toEqual(['AutoAuto mode disabled by settings.', [false, false, true, false]]);
    await take('ArrowDown', 'ArrowDown');
    expect(carriedOutIn().textContent!.trim()).toBe('Everything');
    await choose('Approve');
    expect(answered()).toEqual({ kind: 'plan', decision: 'approve', mode: 'everything' });
  });

  it('is carried out in the one that the goal needs, which nobody chooses here', async () => {
    views.chosen = inMode('everything', true);
    await show(PLAN);
    expect(carriedOutIn).toThrow();
    expect([said('Approve'), said('Approve in a new thread')]).toEqual([undefined, [AFRESH]]);
    await choose('Approve');
    expect(answered()).toEqual({ kind: 'plan', decision: 'approve' });
  });

  it('is sent back with what should be different', async () => {
    await show(PLAN);
    await choose('Request changes…');
    await write('What should change?', 'Keep the old key');
    await choose('Request changes');
    expect(answered()).toEqual({ kind: 'plan', decision: 'revise', words: 'Keep the old key' });
  });

  it('opens beside the chat', async () => {
    await show(PLAN);
    await choose('Open plan');
    expect(doors.sendToSurface).toHaveBeenCalledExactlyOnceWith('threads', { type: 'SELECT_ARTIFACT', artifactId: 'Artifact-7' });
  });

  it('leads to the thread that carries it out afresh', async () => {
    doors.ask.mockResolvedValue({ ok: true, value: { threadId: 'Thread-2' } });
    await show(PLAN);
    await choose('Approve in a new thread');
    await settle();
    expect(doors.sendToSurface).toHaveBeenCalledExactlyOnceWith('threads', { type: 'OPEN_THREAD_CHAT', threadId: 'Thread-2' });
  });
});

describe('a question', () => {
  it('is answered by one press, which the arrows only lead to', async () => {
    await show(ONE);
    byRole('radio', 'Postgres').focus();
    await press('ArrowDown');
    expect(document.activeElement).toBe(byRole('radio', 'SQLite'));
    expect(doors.ask).not.toHaveBeenCalled();
    await press(' ');
    expect(answered()).toEqual({ kind: 'question', answers: { db: { selected: ['lite'] } } });
  });

  it('takes words alone, or with what was chosen', async () => {
    await show(ONE);
    await write('Your own answer', 'Whatever is there already');
    await press('Enter');
    expect(answered()).toEqual({ kind: 'question', answers: { db: { selected: [], words: 'Whatever is there already' } } });

    unmountAll();
    doors.ask.mockClear();
    await show(ONE);
    await write('Your own answer', 'But in memory');
    await choose('SQLite', 'radio');
    expect(answered()).toBeUndefined();
    await choose('Submit');
    expect(answered()).toEqual({ kind: 'question', answers: { db: { selected: ['lite'], words: 'But in memory' } } });
  });

  it('goes with the others in one answer, without those left open', async () => {
    const { root } = await show(SEVERAL);
    expect(byRole('button', 'Submit')).toHaveProperty('disabled', true);
    await choose('Docs', 'checkbox');
    await choose('API', 'checkbox');
    await choose('Postgres', 'radio');
    await choose('SQLite', 'radio');
    expect(root.textContent).toContain('2 of 3 answered');
    expect(doors.ask).not.toHaveBeenCalled();
    await choose('Submit');
    expect(answered()).toEqual({
      kind: 'question',
      answers: { db: { selected: ['lite'] }, parts: { selected: ['docs', 'api'] } },
    });
  });

  it('is left for the next that has no answer by Enter, which sends them after the last', async () => {
    await show(SEVERAL);
    await write('Your own answer: Storage: Which database?', 'The one there is');
    await press('Enter');
    expect(document.activeElement).toBe(byRole('checkbox', 'API'));
    await press('Enter');
    await write('Your own answer: What is it called?', 'Atlas');
    expect(doors.ask).not.toHaveBeenCalled();
    await press('Enter');
    expect(answered()).toEqual({
      kind: 'question',
      answers: { db: { selected: [], words: 'The one there is' }, parts: { selected: ['api'] }, name: { selected: [], words: 'Atlas' } },
    });
  });

  it('takes back a choice that is pressed again', async () => {
    await show(SEVERAL);
    await choose('SQLite', 'radio');
    await choose('SQLite', 'radio');
    expect(byRole('radio', 'SQLite').getAttribute('aria-checked')).toBe('false');
    expect(byRole('button', 'Submit')).toHaveProperty('disabled', true);
  });

  it('offers no words where the agent takes none', async () => {
    await show({ kind: 'question', questions: [{ ...DATABASE, allowCustom: false }] });
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('keeps what was chosen and written when the window connects again', async () => {
    const { props } = await show(SEVERAL);
    await choose('SQLite', 'radio');
    await write('Your own answer: What is it called?', 'Atlas');
    unmountAll();
    await show(SEVERAL, { blockId: props.blockId });
    await choose('Submit');
    expect(answered()).toEqual({
      kind: 'question',
      answers: { db: { selected: ['lite'] }, name: { selected: [], words: 'Atlas' } },
    });
  });
});

describe('values to type in', () => {
  const secret = () => document.querySelector<HTMLInputElement>('input[type="password"]')!;

  it('are sent once those that are needed are there', async () => {
    await show(KEYS);
    expect(byRole('button', 'Submit')).toHaveProperty('disabled', true);
    await write('User', 'ada');
    await enter(secret(), 'hunter2');
    byRole('combobox', 'Region').focus();
    await press('Enter');
    await settle();
    await press('ArrowDown');
    await settle();
    await press('Enter');
    await choose('Submit');
    expect(answered()).toEqual({ kind: 'input', values: { user: 'ada', token: 'hunter2', region: 'eu' } });
  });

  it('leave out what was not given', async () => {
    await show(KEYS);
    await write('User', 'ada');
    await choose('Submit');
    expect(answered()).toEqual({ kind: 'input', values: { user: 'ada' } });
  });

  it('hold a secret no longer than the form that asks for it', async () => {
    const { props } = await show(KEYS);
    await write('User', 'ada');
    await enter(secret(), 'hunter2');
    unmountAll();
    await show(KEYS, { blockId: props.blockId });
    expect(byRole('textbox', 'User')).toHaveProperty('value', 'ada');
    expect(secret().value).toBe('');
  });
});

describe('a folder', () => {
  it('is one of a project, with a worktree of its own where one is wanted', async () => {
    const { root } = await show(FOLDER);
    expect(root.textContent).toContain('Site');
    await choose('Work in its own worktree', 'switch');
    await choose('apack/work/state');
    expect(answered()).toEqual({ kind: 'folder', path: '/work/state', worktree: true });
  });

  it('is any other, and stays open when none was picked', async () => {
    await show({ kind: 'folder' });
    selectDirectory.mockResolvedValueOnce(null).mockResolvedValueOnce('/elsewhere');
    await choose('Another folder…');
    await settle();
    expect(answered()).toBeUndefined();
    await choose('Another folder…');
    await settle();
    expect(answered()).toEqual({ kind: 'folder', path: '/elsewhere' });
  });
});

it.each([
  ['a question', ONE],
  ['values', KEYS],
  ['a folder', FOLDER],
])('ends the turn that asks for %s, which can not go on without', async (_what, request) => {
  await show(request as AgentRequest);
  await choose('Stop without answering');
  expect(doors.ask).toHaveBeenCalledExactlyOnceWith('agents', 'stop', { threadId: 'Thread-1' });
});

describe('a repository', () => {
  const textOf = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

  it('is said with what its files name, and with what goes without trust', async () => {
    const { root } = await show(REPOSITORY);
    expect(textOf(root)).toContain('/work/site');
    expect(textOf(root)).toContain('Its files name 2 things that can run programs, or change how the agent works, without asking you:');
    const partsOf = (item: Element) => Array.from(item.querySelectorAll('span, button, pre, pre + p'), textOf);
    expect(Array.from(root.querySelectorAll('li'), partsOf)).toEqual([
      ['Hook SessionStart', '.claude/settings.json', 'make check'],
      ['Server docs', '.mcp.json', 'KEY=*** node docs.js', "What looks like a key isn't shown."],
    ]);
    const without = byRole('button', 'Work without trusting it').getAttribute('aria-describedby')!;
    expect(document.getElementById(without)!.textContent).toBe(REPOSITORY.without);
  });

  it('opens each file that names something, which is called by its whole path where it is outside the folder', async () => {
    await show({ ...REPOSITORY, folder: '/work/site/.claude' });
    for (const name of ['settings.json', '/work/site/.mcp.json']) await choose(name);
    expect(doors.openSurface.mock.calls).toEqual(REPOSITORY.names.map(({ file }) => ['code', { type: 'explorer.OPEN_FILE', path: file }]));
    expect(doors.ask).not.toHaveBeenCalled();
    unmountAll();
    // One beside it, whose name begins as the folder's does
    await show({ ...REPOSITORY, folder: '/work/si' });
    expect(buttons().map(textOf)).toContain('/work/site/.mcp.json');
  });

  it('says that the answer is none for Git where what Git would run there could not be read, and only where Git is there', async () => {
    const forGit = "your answer doesn't count for Git. Code asks you about that once it can be read.";
    const { root } = await show(REPOSITORY);
    expect(textOf(root)).toContain('Every agent, and Git, then goes by what its files name');
    expect(textOf(root)).not.toContain(forGit);
    unmountAll();
    const { root: unseen } = await show({ ...REPOSITORY, gitUnseen: true });
    expect(textOf(unseen)).toContain(forGit);
    expect(textOf(unseen)).toContain('Every agent then goes by what its files name');
    unmountAll();
    const { root: none } = await show({ ...REPOSITORY, repository: '/work/site', isInRepository: false, gitUnseen: true });
    expect(textOf(none)).not.toContain('Git');
  });

  it.each([
    ['Trust this repository', true],
    ['Work without trusting it', false],
  ])('is answered with %s', async (name, trusted) => {
    await show(REPOSITORY);
    await choose(name);
    expect(answered()).toEqual({ kind: 'repository', trusted });
  });

  it('is called a folder where it is none', async () => {
    await show({ ...REPOSITORY, repository: '/work/site', isInRepository: false });
    await choose('Trust this folder');
    expect(answered()).toEqual({ kind: 'repository', trusted: true });
  });

  it('says that what a new worktree names is not known yet, whether anything else is or not', async () => {
    const { root } = await show({ ...REPOSITORY, makesWorktree: true });
    expect(textOf(root)).toContain("What the files there name besides can't be known before that.");
    unmountAll();
    const { root: alone } = await show({ ...REPOSITORY, names: [], makesWorktree: true });
    expect(textOf(alone)).toContain("What the files there would run can't be known before that.");
    expect(alone.querySelector('ul')).toBeNull();
  });

  it('is left without an answer, which ends the turn', async () => {
    await show(REPOSITORY);
    await choose('Stop without answering');
    expect(doors.ask).toHaveBeenCalledExactlyOnceWith('agents', 'stop', { threadId: 'Thread-1' });
  });

  it.each([
    [true, 'Trusted'],
    [false, 'Not trusted'],
  ])('keeps what it named once it is answered with %s', async (trusted, said) => {
    const { root } = await show(REPOSITORY, { closed: true, answer: { kind: 'repository', trusted } });
    expect(textOf(root)).toContain('node docs.js');
    expect(textOf(root).endsWith(said)).toBe(true);
    expect(buttons().map(textOf)).toEqual(['.claude/settings.json', '.mcp.json']);
  });
});

describe('an answer on its way', () => {
  it('is said by the button that was pressed, and no other is sent before the block is closed', async () => {
    const settled = holdAnswer();
    const { root, props } = await show(COMMAND);
    await choose('Allow');
    expect(byRole('button', 'Allow').getAttribute('aria-busy')).toBe('true');
    expect(canBePressed().map(({ textContent }) => textContent!.trim())).toEqual(['Everything passed to Bash (2 fields)']);
    await press('Enter');

    settled({ ok: true, value: {} });
    await settle();
    await press('Enter');
    expect(doors.ask).toHaveBeenCalledTimes(1);

    Object.assign(props, { closed: true, answer: { kind: 'permission', choice: 'allow' } });
    await nextTick();
    expect(root.textContent).toContain('Your answerAllow');
    expect(canBePressed()).toHaveLength(1);
  });

  it('says so when it came too late, and asks no more', async () => {
    doors.ask.mockResolvedValue({ ok: false, failure: { kind: 'gone', message: 'The agent is no longer waiting for this answer' } });
    const { root, props } = await show(ONE);
    await choose('SQLite', 'radio');
    await settle();
    expect(prompts.notices).toEqual([
      { kind: 'warning', title: 'Your answer came too late', text: 'The agent is no longer waiting for this answer' },
    ]);
    expect(buttons()).toEqual([]);

    // Somebody answered it in another window, and the row says what
    Object.assign(props, { closed: true, answer: { kind: 'question', answers: { db: { selected: ['pg'] } } } });
    await nextTick();
    expect(root.textContent).toContain('Postgres');
  });

  it('gives back what was written when it came too late', async () => {
    doors.ask.mockResolvedValue({ ok: false, failure: { kind: 'gone', message: 'The agent is no longer waiting for this answer' } });
    const { root } = await show(PLAN);
    await choose('Request changes…');
    await write('What should change?', 'Keep the old key');
    await press('Enter');
    await settle();
    expect(root.textContent).toContain('You wrote: Keep the old key');
    unmountAll();

    const { root: other } = await show(ONE);
    await write('Your own answer', 'The one there is');
    await press('Enter');
    await settle();
    expect(other.textContent).toContain('You wrote: The one there is');
  });

  it('can be given again from where it was when it did not arrive', async () => {
    const settled = holdAnswer();
    await show(ONE);
    await write('Your own answer', 'The one there is');
    await press('Enter');
    // A browser takes the focus from a field that can't be used, which jsdom doesn't
    byRole('textbox', 'Your own answer').blur();
    settled({ ok: false, failure: { kind: 'unavailable', message: 'The app is starting again' } });
    await settle();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe('The app is starting again');
    expect(document.activeElement).toBe(byRole('textbox', 'Your own answer'));

    doors.ask.mockClear();
    await press('Enter');
    expect(answered()).toEqual({ kind: 'question', answers: { db: { selected: [], words: 'The one there is' } } });
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('once it is closed', () => {
  it.each<[string, AgentRequest, RequestAnswer, string[]]>([
    ['the choice', COMMAND, { kind: 'permission', choice: 'deny' }, ['Deny']],
    ['the decision and its words', PLAN, { kind: 'plan', decision: 'revise', words: 'Keep it' }, ['Changes requested: Keep it']],
    [
      'each question with its answer',
      SEVERAL,
      { kind: 'question', answers: { db: { selected: ['pg'], words: 'On 5433' }, parts: { selected: ['api', 'docs'] } } },
      ['Which database?Postgres — On 5433', 'Which parts?API, Docs', 'What is it called?No answer'],
    ],
    [
      'what was typed, but for a secret',
      KEYS,
      { kind: 'input', values: { user: 'ada', region: 'us' } },
      ['Userada', 'TokenSecret (not saved)', 'RegionAmerica'],
    ],
    ['the folder', FOLDER, { kind: 'folder', path: '/work/site', worktree: true }, ['/work/site, in its own worktree']],
  ])('says %s', async (_what, request, answer, texts) => {
    const { root } = await show(request, { closed: true, answer });
    for (const text of texts) expect(root.textContent).toContain(text);
    expect(root.querySelector('form, input, textarea, [role="radio"], [role="checkbox"], [role="switch"]')).toBeNull();
  });

  it.each([COMMAND, PLAN, ONE, KEYS, FOLDER])('says of a $kind that the turn ended without an answer', async (request) => {
    const { root } = await show(request, { closed: true });
    expect(root.textContent).toContain('The turn ended without an answer');
    expect(() => byRole('button', 'Deny')).toThrow();
  });
});

describe('the focus', () => {
  /** What the chat has around a message, and the field it is answered in */
  function chat() {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div data-message-id="Message-0"><button>Copy</button></div><textarea aria-label="Message"></textarea>',
    );
  }

  it('stays where the person writes', async () => {
    chat();
    byRole('textbox', 'Message').focus();
    await show(COMMAND);
    expect(document.activeElement).toBe(byRole('textbox', 'Message'));
  });

  it('stays in the chat where the person is there with the pointer', async () => {
    chat();
    isOnKeys = false;
    byRole('button', 'Copy').focus();
    await show(COMMAND);
    expect(document.activeElement).toBe(byRole('button', 'Copy'));
  });

  it('stays outside the chat, and nowhere', async () => {
    await show(COMMAND);
    expect(document.activeElement).toBe(document.body);
    document.body.insertAdjacentHTML('beforeend', '<button>Elsewhere</button>');
    byRole('button', 'Elsewhere').focus();
    await show(ONE);
    expect(document.activeElement).toBe(byRole('button', 'Elsewhere'));
  });

  it('is on the first thing to press for who goes about the chat with the keys', async () => {
    chat();
    byRole('button', 'Copy').focus();
    await show(COMMAND);
    expect(document.activeElement).toBe(byRole('button', 'Allow'));
  });

  it('is on no where that comes first, as for what can not be made good again', async () => {
    chat();
    byRole('button', 'Copy').focus();
    await show({ ...COMMAND, choices: COMMAND.choices.toReversed() });
    expect(document.activeElement).toBe(byRole('button', 'Deny'));
  });

  it('is on all of what is allowed for good, which no press answers before the next tab', async () => {
    chat();
    byRole('button', 'Copy').focus();
    await show(REPOSITORY);
    expect(document.activeElement).toBe(byRole('group', 'Repository'));
    await press('Enter');
    expect(doors.ask).not.toHaveBeenCalled();
  });

  it('goes from one request that was answered with the keys to the next, which the same press does not answer', async () => {
    const { props } = await show(PLAN);
    await choose('Approve');
    props.closed = true;
    await nextTick();
    expect(document.activeElement).toBe(document.body);

    doors.ask.mockClear();
    await show(COMMAND);
    expect(document.activeElement).toBe(byRole('button', 'Allow'));
    await press('Enter', { repeat: true });
    expect(doors.ask).not.toHaveBeenCalled();
    await press('Enter');
    expect(answered()).toEqual({ kind: 'permission', choice: 'allow' });
  });

  it('is not taken once the person went on with the pointer', async () => {
    const { props } = await show(PLAN);
    await choose('Approve');
    props.closed = true;
    await nextTick();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await show(COMMAND);
    expect(document.activeElement).toBe(document.body);
  });
});
