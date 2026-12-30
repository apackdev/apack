// A thread's session with its agent: what the next turn goes by and how each of it is changed, what it was allowed, its goal,
// and what is known of the session. The commands it asks for are carried out here as the agents feature carries them out
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import { byRole, fakeSettings, mount, press, settle, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { claudeSettings } from '../../../../src/features/agents/be/providers/claude-code/settings.ts';
import { codexSettings } from '../../../../src/features/agents/be/providers/codex/settings.ts';
import type { AgentGoal } from '../../../../src/features/agents/be/types.ts';
import type { AgentInfo, SessionInfo } from '../../../../src/features/agents/be/views.ts';
import { formatCost, formatTokens } from '../../../../src/features/agents/words.ts';
import SessionPanel from '../../../../src/extensions/artifacts/viewers/SessionPanel.vue';

const doors = vi.hoisted(() => ({ ask: vi.fn(), openSurface: vi.fn(), agents: vi.fn(), sessions: vi.fn() }));
vi.mock('#generated/events.ts', () => ({ ask: doors.ask }));
vi.mock('#generated/fe.ts', async (load) => ({
  ...(await load<object>()),
  openSurface: doors.openSurface,
  useFeature: () => ({
    view: { agents: doors.agents, sessions: doors.sessions },
    run: {
      revoke: (args: object) => doors.ask('agents', 'revoke', args),
      forgetDistrust: (args: object) => doors.ask('agents', 'forgetDistrust', args),
    },
  }),
}));

const CLAUDE: AgentInfo = {
  id: 'claude-code',
  name: 'Claude Code',
  settings: claudeSettings,
  atOnce: ['permissionMode'],
  commands: [],
  install: 'npm install -g claude',
  signIn: 'claude login',
};
const CODEX: AgentInfo = {
  id: 'codex',
  name: 'Codex',
  settings: codexSettings,
  atOnce: ['approvals'],
  commands: [],
  install: 'npm install -g codex',
  signIn: 'codex login',
};
/** One this pack knows nothing of, but that it is there */
const THIRD: AgentInfo = {
  id: 'third',
  name: 'Third',
  settings: {
    type: 'object',
    properties: {
      pace: {
        type: 'string',
        title: 'Pace',
        enum: ['slow', 'fast'],
        default: 'slow',
        'x-labels': { slow: 'Slowly', fast: 'Quickly' },
        'x-control': 'segmented',
      },
    },
  },
  atOnce: [],
  commands: [],
  install: 'brew install third',
  signIn: 'third login',
};
/** What an agent is set to for as long as it works towards a goal */
const TOWARDS_GOAL: Record<string, Record<string, unknown>> = {
  'claude-code': { permissionMode: 'bypassPermissions' },
  codex: { approvals: 'auto_review', sandbox: 'workspace-write' },
};

interface Row extends Omit<SessionInfo, 'settings' | 'fixed'> {
  thread: string;
  /** What the thread has set, which may be less than what holds */
  set: Record<string, unknown>;
}
const NO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
const rowOf = (agent: string, more: Partial<Row> = {}): Row => ({
  id: `AgentSession-${agent}` as Row['id'],
  thread: 'Thread-1',
  agent,
  addDirs: [],
  allowedTools: [],
  set: {},
  plan: false,
  turns: 0,
  took: 0,
  usage: NO_USAGE,
  ...more,
});

let app: { agents: AgentInfo[] | undefined; rows: Row[]; error?: string };
const defaultsOf = (agent: string) =>
  Object.fromEntries(
    Object.entries(app.agents!.find(({ id }) => id === agent)!.settings.properties).flatMap(([name, setting]) =>
      'default' in setting ? [[name, setting.default]] : [],
    ),
  );
const sessionsOf = (thread: string): SessionInfo[] =>
  app.rows
    .filter((row) => row.thread === thread)
    .map(({ thread: _thread, set, ...row }) => {
      const pinned = row.goal?.state === 'active' ? (TOWARDS_GOAL[row.agent] ?? {}) : {};
      return { ...row, settings: { ...defaultsOf(row.agent), ...set, ...pinned }, fixed: Object.keys(pinned) };
    });

interface Asked {
  threadId: string;
  agent: string;
  change: Record<string, unknown>;
  text: string;
  grant: string;
}
function carryOut(command: string, { threadId, agent, change, text, grant }: Asked) {
  let row = app.rows.find((one) => one.thread === threadId && one.agent === agent);
  if (!row) {
    app.rows.push(rowOf(agent, { thread: threadId }));
    row = app.rows.at(-1)!;
  }
  if (command === 'changeSettings') {
    row.set = Object.fromEntries(Object.entries({ ...row.set, ...change }).filter(([, value]) => value !== null));
    return {};
  }
  if (command === 'revoke') {
    row.allowedTools = row.allowedTools.filter((each) => each !== grant);
    row.addDirs = row.addDirs.filter((each) => each !== grant);
    return undefined;
  }
  if (command === 'forgetDistrust') {
    row.distrusts = undefined;
    return undefined;
  }
  if (text === 'clear') row.goal = undefined;
  else if (text === 'pause') row.goal!.state = 'paused';
  else if (text === 'resume') row.goal!.state = 'active';
  else row.goal = { text, state: 'active', turns: 1 };
  return { threadId, messageId: 'Message-1', started: false };
}

beforeEach(() => {
  app = reactive({ agents: [CLAUDE, CODEX], rows: [] });
  doors.agents.mockReturnValue({
    get data() {
      return app.agents;
    },
  });
  doors.sessions.mockImplementation((args: () => { threadId: string }) => ({
    get data() {
      return app.agents && !app.error ? sessionsOf(args().threadId) : undefined;
    },
    get error() {
      return app.error;
    },
  }));
  doors.ask.mockImplementation(async (_feature: string, command: string, args: Asked) => ({ ok: true, value: carryOut(command, args) }));
  startFeTestRuntime({ settings: fakeSettings({ features: { 'default-setup/agents': { agents: {} } } }) });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  for (const door of Object.values(doors)) door.mockReset();
});

async function open(rows: Row[], given: { agent?: string } = {}) {
  app.rows = rows;
  const props = reactive<{ threadId: IdOf; agent?: string }>({ threadId: 'Thread-1', ...given });
  await mount(SessionPanel, props);
  return props;
}

const text = () => document.body.textContent!;
const has = (role: string, name: string) => {
  try {
    return Boolean(byRole(role, name));
  } catch {
    return false;
  }
};
async function choose(role: string, name: string) {
  byRole(role, name).click();
  await settle();
}
async function write(name: string, words: string) {
  const field = byRole('textbox', name) as HTMLInputElement;
  field.focus();
  field.value = words;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}
async function enter(name: string, words: string) {
  await write(name, words);
  await press('Enter');
  await settle();
}
/** Chooses from a list with the keys, the arrows from the one that is chosen on */
async function pick(name: string, ...arrows: Array<'ArrowDown' | 'ArrowUp'>) {
  byRole('combobox', name).focus();
  for (const key of ['Enter', ...arrows, 'Enter']) {
    await press(key);
    await settle();
  }
}
const asked = () => doors.ask.mock.calls.map(([feature, command, args]) => ({ feature, command, ...args }));
const isChecked = (name: string) => (byRole('radio', name) as HTMLInputElement).checked;
const refuse = (message: string) => doors.ask.mockResolvedValue({ ok: false, failure: { kind: 'failed', message } });

describe('a setting', () => {
  /** How a person changes each there is, and what they see of it from then on */
  const CHANGES: Record<string, Array<{ setting: string; to: unknown; by: () => Promise<void>; shown: () => boolean }>> = {
    'claude-code': [
      { setting: 'permissionMode', to: 'default', by: () => choose('radio', 'Ask'), shown: () => isChecked('Ask') },
      {
        setting: 'model',
        to: 'opus',
        by: () => enter('Model', 'opus'),
        shown: () => (byRole('textbox', 'Model') as HTMLInputElement).value === 'opus',
      },
      {
        setting: 'effort',
        to: 'medium',
        by: () => pick('Effort', 'ArrowDown', 'ArrowDown'),
        shown: () => byRole('combobox', 'Effort').textContent!.trim() === 'Medium',
      },
      {
        setting: 'worktree',
        to: true,
        by: () => choose('switch', 'Worktree'),
        shown: () => byRole('switch', 'Worktree').ariaChecked === 'true',
      },
    ],
    codex: [
      { setting: 'approvals', to: 'auto_review', by: () => choose('radio', 'Auto-review'), shown: () => isChecked('Auto-review') },
      { setting: 'sandbox', to: 'read-only', by: () => choose('radio', 'Read only'), shown: () => isChecked('Read only') },
      {
        setting: 'network',
        to: true,
        by: () => choose('switch', 'Network'),
        shown: () => byRole('switch', 'Network').ariaChecked === 'true',
      },
      { setting: 'webSearch', to: 'live', by: () => choose('radio', 'Live'), shown: () => isChecked('Live') },
      {
        setting: 'model',
        to: 'gpt',
        by: () => enter('Model', 'gpt'),
        shown: () => (byRole('textbox', 'Model') as HTMLInputElement).value === 'gpt',
      },
      {
        setting: 'effort',
        to: 'minimal',
        by: () => pick('Effort', 'ArrowDown'),
        shown: () => byRole('combobox', 'Effort').textContent!.trim() === 'Minimal',
      },
    ],
  };

  it.each([CLAUDE, CODEX])('of $name is changed by itself, every one of them, and shown as what the next turn goes by', async (agent) => {
    const changes = CHANGES[agent.id]!;
    expect(changes.map(({ setting }) => setting)).toEqual(Object.keys(agent.settings.properties));
    await open([rowOf(agent.id)]);
    for (const { setting, to, by, shown } of changes) {
      expect(shown()).toBe(false);
      await by();
      expect(asked().at(-1)).toEqual({
        feature: 'agents',
        command: 'changeSettings',
        threadId: 'Thread-1',
        agent: agent.id,
        change: { [setting]: to },
      });
      expect(shown()).toBe(true);
    }
    expect(doors.ask).toHaveBeenCalledTimes(changes.length);
  });

  it('is said to hold from when it does: at once for what the agent asks about, or else from the next turn on', async () => {
    const all = 'Changes apply from the next turn.';
    await open([rowOf('claude-code')]);
    expect(text()).toContain('A change to Permissions applies at once, any other from the next turn.');
    // One that can't be changed for now is no change to speak of
    app.rows[0]!.goal = { text: 'Every spec passes', state: 'active', turns: 3 };
    await settle();
    expect(text()).toContain(all);
    unmountAll();
    app.agents = [THIRD];
    await open([rowOf('third')]);
    expect(text()).toContain(all);
  });

  it('is said not to be all where the next turn plans', async () => {
    const planning = 'Plan mode is on: the agent changes nothing until you approve its plan';
    await open([rowOf('claude-code', { plan: true })]);
    expect(text()).toContain(planning);
    app.rows[0]!.plan = false;
    await settle();
    expect(text()).not.toContain(planning);
  });

  it('is what the agent has it be before anybody chose', async () => {
    await open([rowOf('claude-code')]);
    expect(isChecked('Edits')).toBe(true);
    expect(isChecked('Ask')).toBe(false);
    expect(byRole('combobox', 'Effort').textContent).toContain("Claude Code's default");
  });

  it.each([
    { setting: 'permissionMode', back: () => choose('button', 'Reset Permissions') },
    { setting: 'model', back: () => enter('Model', '') },
    { setting: 'effort', back: () => pick('Effort', 'ArrowUp') },
  ])("goes back to the agent's own: $setting", async ({ setting, back }) => {
    await open([rowOf('claude-code', { set: { permissionMode: 'default', model: 'opus', effort: 'low' } })]);
    await back();
    expect(asked().map(({ change }) => change)).toEqual([{ [setting]: null }]);
    expect(app.rows[0]!.set).not.toHaveProperty(setting);
  });

  it('stays as it is where the change is refused, and says why beside it', async () => {
    await open([rowOf('claude-code')]);
    refuse('The thread is gone');
    await choose('radio', 'Ask');
    expect(text()).toContain('The thread is gone');
    expect(isChecked('Edits')).toBe(true);
  });

  it('that its goal needs as it is can not be changed until it stops working towards that, and says so', async () => {
    const goal: AgentGoal = { text: 'Every spec passes', state: 'active', turns: 3 };
    await open([rowOf('codex', { goal, set: { sandbox: 'read-only' } })]);
    expect(text()).toContain("SandboxFolderThis can't be changed while the agent works on its goal.");
    expect(text()).toContain("ApprovalsAuto-reviewThis can't be changed while the agent works on its goal.");
    expect(has('radio', 'Read only')).toBe(false);
    expect(has('switch', 'Network')).toBe(true);

    await choose('button', 'Pause');
    expect(isChecked('Read only')).toBe(true);
    expect(text()).not.toContain("can't be changed");
  });

  it('can be chosen before the first message', async () => {
    await open([], { agent: 'codex' });
    expect(text()).toContain('The session starts with your first message');
    expect(text()).toContain('npm install -g codex');
    await choose('switch', 'Network');
    expect(app.rows).toMatchObject([{ thread: 'Thread-1', agent: 'codex', set: { network: true } }]);
    expect(byRole('switch', 'Network').ariaChecked).toBe('true');
  });

  it('that is still being written goes to the thread it was written for', async () => {
    const props = await open([rowOf('claude-code'), rowOf('claude-code', { thread: 'Thread-2' })]);
    await write('Model', 'opus');
    props.threadId = 'Thread-2';
    await settle();
    expect(asked()).toMatchObject([{ threadId: 'Thread-1', change: { model: 'opus' } }]);
    expect(byRole('textbox', 'Model')).toHaveProperty('value', '');
  });
});

describe('a goal', () => {
  const goalIn = (state: AgentGoal['state']): AgentGoal => ({ text: 'Every spec passes', state, turns: 3 });

  it.each([
    { state: 'active', says: 'In progress 3 of up to 50 turns', offers: ['Pause', 'Edit…', 'Clear'] },
    { state: 'paused', says: 'Paused 3 of up to 50 turns', offers: ['Resume', 'Edit…', 'Clear'] },
    { state: 'reached', says: 'Reached after 3 turns', offers: ['Continue', 'New goal…', 'Clear'] },
    { state: 'ended', says: 'Not reached after 3 turns', offers: ['Continue', 'New goal…', 'Clear'] },
  ] as const)('that is $state says so, and offers what can be done', async ({ state, says, offers }) => {
    await open([rowOf('claude-code', { goal: goalIn(state) })]);
    const section = byRole('heading', 'Goal').closest('section')!;
    expect(section.textContent).toContain(says);
    expect(section.textContent).toContain('Every spec passes');
    expect([...section.querySelectorAll('button')].map((button) => button.textContent!.trim())).toEqual(offers);
  });

  it.each([
    { state: 'active', press: 'Pause', text: 'pause', after: 'Paused' },
    { state: 'paused', press: 'Resume', text: 'resume', after: 'In progress' },
    { state: 'reached', press: 'Continue', text: 'resume', after: 'In progress' },
    { state: 'active', press: 'Clear', text: 'clear', after: 'Set a goal…' },
  ] as const)('that is $state is changed with $press', async ({ state, press: button, text: words, after }) => {
    await open([rowOf('claude-code', { goal: goalIn(state) })]);
    await choose('button', button);
    expect(asked()).toEqual([
      { feature: 'agents', command: 'slash', threadId: 'Thread-1', agent: 'claude-code', name: 'goal', text: words },
    ]);
    expect(text()).toContain(after);
  });

  it('is given in words, which may begin as one of the command does', async () => {
    await open([rowOf('claude-code')]);
    await choose('button', 'Set a goal…');
    expect(document.activeElement).toBe(byRole('textbox', 'Goal'));
    await enter('Goal', '  pause the leak  ');
    expect(asked().map((one) => one.text)).toEqual(['pause the leak']);
    expect(text()).toContain('In progress 1 of up to 50 turns');
    expect(text()).toContain('pause the leak');
    expect(document.activeElement).toBe(byRole('button', 'Edit…'));
  });

  it.each([
    { state: 'active', action: 'Save' },
    { state: 'paused', action: 'Start' },
  ] as const)('that is $state is changed from the words it has, and worked towards from then on', async ({ state, action }) => {
    await open([rowOf('claude-code', { goal: goalIn(state) })]);
    await choose('button', 'Edit…');
    expect(byRole('textbox', 'Goal')).toHaveProperty('value', 'Every spec passes');
    await write('Goal', 'Every spec passes twice');
    await choose('button', action);
    expect(asked().map((one) => one.text)).toEqual(['Every spec passes twice']);
    expect(text()).toContain('In progress 1 of up to 50 turns');
    expect(text()).toContain('Every spec passes twice');
  });

  it('that is over is followed by one of its own', async () => {
    await open([rowOf('claude-code', { goal: goalIn('reached') })]);
    await choose('button', 'New goal…');
    expect(byRole('textbox', 'Goal')).toHaveProperty('value', '');
    await enter('Goal', 'Ship it');
    expect(asked().map((one) => one.text)).toEqual(['Ship it']);
  });

  it('that is refused keeps its words, and says why', async () => {
    await open([rowOf('claude-code')]);
    refuse('The thread is gone');
    await choose('button', 'Set a goal…');
    await enter('Goal', 'Ship it');
    expect(document.querySelector('[role="alert"]')!.textContent).toBe('The thread is gone');
    expect(byRole('textbox', 'Goal')).toHaveProperty('value', 'Ship it');
  });

  it('that is half written is there when the panel is drawn again, until it is given up', async () => {
    await open([rowOf('claude-code')]);
    await choose('button', 'Set a goal…');
    await write('Goal', 'Ship');
    unmountAll();
    await open([rowOf('claude-code')]);
    expect(byRole('textbox', 'Goal')).toHaveProperty('value', 'Ship');

    byRole('textbox', 'Goal').focus();
    await press('Escape');
    await settle();
    expect(document.activeElement).toBe(byRole('button', 'Set a goal…'));
    unmountAll();
    await open([rowOf('claude-code')]);
    expect(has('textbox', 'Goal')).toBe(false);
  });
});

describe('what it was allowed in the thread', () => {
  const items = () => [...document.querySelectorAll('[aria-label="Allowed in this thread"] li')].map((item) => item.textContent!.trim());

  it('is not spoken of where it was allowed nothing', async () => {
    await open([rowOf('claude-code')]);
    expect(has('heading', 'Allowed in this thread')).toBe(false);
  });

  it('is its rules and the folders beside its own, each of which can be taken back', async () => {
    await open([rowOf('claude-code', { allowedTools: ['WebFetch(domain:example.com)'], addDirs: ['/work/state'] })]);
    expect(has('heading', 'Allowed in this thread')).toBe(true);
    expect(items()).toEqual(['WebFetch(domain:example.com)', '/work/state']);

    await choose('button', 'Remove WebFetch(domain:example.com)');
    expect(items()).toEqual(['/work/state']);
    await choose('button', 'Remove /work/state');
    const revoked = { feature: 'agents', command: 'revoke', threadId: 'Thread-1', agent: 'claude-code' };
    expect(asked()).toEqual([
      { ...revoked, grant: 'WebFetch(domain:example.com)' },
      { ...revoked, grant: '/work/state' },
    ]);
    // The keyboard stays where it was, rather than at the top of the window
    expect(has('heading', 'Allowed in this thread')).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('the repository that it was told not to trust', () => {
  const NAME = 'Not trusted in this thread';
  const items = () => [...document.querySelectorAll(`[aria-label="${NAME}"] li`)].map((item) => item.textContent!.trim());

  it('is not spoken of where there is none', async () => {
    await open([rowOf('claude-code')]);
    expect(has('heading', NAME)).toBe(false);
  });

  it('is one that the agent asks about again once it is removed', async () => {
    await open([rowOf('claude-code', { distrusts: '/work/site/.git' })]);
    expect(items()).toEqual(['/work/site/.git']);
    await choose('button', 'Remove /work/site/.git');
    expect(items()).toEqual([]);
    expect(asked()).toEqual([{ feature: 'agents', command: 'forgetDistrust', threadId: 'Thread-1', agent: 'claude-code' }]);
    // The keyboard stays where it was, rather than at the top of the window
    expect(has('heading', NAME)).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('what is known of the session', () => {
  /** The rows of the list below the settings, as they are read */
  const facts = () =>
    Object.fromEntries(
      [...document.querySelectorAll('dl:last-of-type dt')].map((name) => [
        name.textContent!.trim(),
        name.nextElementSibling!.textContent!.trim(),
      ]),
    );

  it('is where it works, how to go on with it in a terminal, and what its turns took', async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (words: string) => void written.push(words) },
    });
    const usage = { input: 1000, output: 2000, cacheRead: 9000, cacheWrite: 0, reasoning: 500 };
    await open([
      rowOf('claude-code', {
        ref: 'abc',
        cwd: '/work/apack-harbor',
        worktreeOf: '/work/apack',
        model: 'opus-5',
        terminal: 'claude --resume abc',
        turns: 4,
        took: 94_000,
        usage,
        cost: 1.25,
      }),
    ]);
    expect(facts()).toEqual({
      Folder: '/work/apack-harbor',
      'Worktree of': '/work/apack',
      'Last model used': 'opus-5',
      'Session ID': 'abc',
      'Terminal command': 'claude --resume abc',
      Turns: '4',
      'Total time': '1 min 34 s',
      Tokens: `${formatTokens(10_000)} tokens read (${formatTokens(9000)} from the cache), ${formatTokens(2000)} written`,
      'Thinking': `${formatTokens(500)} of the tokens written`,
      Cost: formatCost(1.25),
    });
    expect(text()).not.toContain('npm install');

    for (const name of ['Copy folder path', 'Copy session ID', 'Copy command']) await choose('button', name);
    expect(written).toEqual(['/work/apack-harbor', 'abc', 'claude --resume abc']);

    await choose('button', 'Open in terminal');
    expect(doors.openSurface.mock.calls).toEqual([
      ['code', { type: 'terminal.CREATE', target: 'tab', command: 'claude --resume abc', cwd: '/work/apack-harbor' }],
    ]);
  });

  it('is little before its first turn: no folder, no tokens and no cost', async () => {
    await open([rowOf('codex')]);
    expect(facts()).toEqual({ Folder: 'Chosen when the session starts', Turns: '0' });
    expect(has('button', 'Open in terminal')).toBe(false);
    expect(has('heading', 'Context window')).toBe(false);
  });

  it('is how full its conversation is, and with what where the agent says', async () => {
    const window = {
      tokens: 150_000,
      max: 200_000,
      percentage: 75,
      categories: [{ name: 'Messages', tokens: 140_000, percentage: 70 }],
      lists: [{ title: 'Memory files', items: [{ name: '/work/CLAUDE.md', tokens: 900 }] }],
    };
    await open([rowOf('claude-code', { window })]);
    expect(text()).toContain(`75%`);
    expect(text()).toContain(`${formatTokens(150_000)} of ${formatTokens(200_000)} tokens used`);
    expect(text()).toContain(`Messages${formatTokens(140_000)}70.0%`);
    await choose('button', 'Memory files');
    expect(text()).toContain(`/work/CLAUDE.md${formatTokens(900)}`);
  });

  it('is why its last turn failed', async () => {
    await open([rowOf('codex', { error: 'Codex wasn’t found. Install it with `npm install -g codex`.' })]);
    const failure = byRole('region', 'The last turn failed');
    expect(failure.textContent).toContain('Codex wasn’t found. Install it with npm install -g codex.');
    expect(failure.querySelector('code')?.textContent).toBe('npm install -g codex');
  });
});

describe('a thread', () => {
  it('that talked to several agents shows each, the one it talks to now first', async () => {
    const props = await open([rowOf('claude-code', { ref: 'one' }), rowOf('codex', { ref: 'two' })], { agent: 'codex' });
    expect(isChecked('Codex')).toBe(true);
    expect(text()).toContain('two');

    await choose('radio', 'Claude Code');
    expect(text()).toContain('one');
    expect(has('radio', 'Edits')).toBe(true);

    props.agent = 'claude-code';
    await settle();
    props.agent = 'codex';
    await settle();
    expect(isChecked('Codex')).toBe(true);
  });

  it('shows the last agent it began to talk to where none is said', async () => {
    await open([rowOf('claude-code'), rowOf('codex')]);
    expect(isChecked('Codex')).toBe(true);
  });

  it('shows any agent that is registered, by the name it has here', async () => {
    stopFeTestRuntime();
    startFeTestRuntime({ settings: fakeSettings({ features: { 'default-setup/agents': { agents: { third: { name: 'My own' } } } } }) });
    app.agents = [CLAUDE, CODEX, THIRD];
    await open([], { agent: 'third' });
    expect(byRole('heading', 'My own')).toBeTruthy();
    expect(text()).toContain('brew install third');
    await choose('radio', 'Quickly');
    expect(asked()).toMatchObject([{ agent: 'third', change: { pace: 'fast' } }]);
    expect(isChecked('Quickly')).toBe(true);
  });

  it('no agent has worked in says so', async () => {
    await open([]);
    expect(text()).toContain('No session yet');
  });

  it('says that it waits for its session, and why it can not be shown', async () => {
    app.agents = undefined;
    await open([]);
    expect(text()).toContain('Loading the session');
    app.error = 'The data is being replaced';
    await nextTick();
    expect(text()).toContain("Couldn't load the session");
    expect(text()).toContain('The data is being replaced');
  });
});
