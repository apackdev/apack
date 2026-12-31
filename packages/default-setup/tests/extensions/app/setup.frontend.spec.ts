// The first time the app is opened: which agents are there, where to work, and which earlier sessions become threads
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import Setup from '../../../src/extensions/app/Setup.vue';

const run = vi.hoisted(() => ({ check: vi.fn(), findFolders: vi.fn(), setUp: vi.fn() }));
vi.mock('#generated/fe.ts', async (load) => ({
  ...(await load<object>()),
  useFeature: () => ({
    view: {
      agents: () => ({
        data: [
          { id: 'claude-code', name: 'Claude Code', install: 'install-claude', signIn: 'claude login' },
          { id: 'codex', name: 'Codex', install: 'install-codex', signIn: 'codex login' },
        ],
      }),
    },
    run,
  }),
}));

const isThere = { ok: true, value: { program: '/bin/agent', account: 'user@example.com' } };
const isNot = { ok: false, failure: { kind: 'not-there', message: `Codex wasn't found at "codex"` } };
let prompts: ReturnType<typeof fakePrompts>;

beforeEach(() => {
  prompts = fakePrompts();
  startFeTestRuntime({ prompts });
  run.check.mockReset().mockResolvedValue(isThere);
  run.findFolders.mockReset().mockResolvedValue({
    ok: true,
    value: [
      { path: '/work/site', sessions: { 'claude-code': 2, codex: 1 } },
      { path: '/work/shop', sessions: { 'claude-code': 3 } },
    ],
  });
  run.setUp.mockReset().mockResolvedValue({ ok: true, value: { threads: 0, failed: 0 } });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

async function open() {
  await mount(Setup);
  await settle();
}
const press = async (role: string, name: string) => {
  byRole(role, name).click();
  await settle();
};
const says = () => document.body.textContent!;

it('takes in the folders and the sessions that were chosen, and starts new threads with the agent that was', async () => {
  await open();
  await press('checkbox', 'site');
  await press('checkbox', 'shop');
  expect(says()).toContain('5 Claude Code sessions');
  await press('checkbox', '5 Claude Code sessions');
  await press('radio', 'Codex');
  run.setUp.mockResolvedValue({ ok: true, value: { threads: 4, failed: 1 } });
  await press('button', 'Start');
  expect(run.setUp).toHaveBeenCalledExactlyOnceWith({
    folders: ['/work/site', '/work/shop'],
    importFrom: ['claude-code'],
    agent: 'codex',
  });
  expect(prompts.notices).toEqual([{ kind: 'warning', title: '4 sessions imported', text: "1 session couldn't be read." }]);
});

it('imports nothing of a folder that was let go of again', async () => {
  await open();
  await press('checkbox', 'site');
  await press('checkbox', '1 Codex session');
  await press('checkbox', 'site');
  await press('button', 'Start');
  expect(run.setUp).toHaveBeenCalledExactlyOnceWith({ folders: [], importFrom: [], agent: 'claude-code' });
});

it('says how an agent that is not there is installed, and goes on with the one that is', async () => {
  run.check.mockImplementation(async ({ agent }) => (agent === 'codex' ? isNot : isThere));
  await open();
  expect(says()).toContain(`Codex wasn't found at "codex"`);
  expect(says()).toContain('install-codex');
  expect(document.querySelector('[role="radiogroup"]')).toBeNull();
  await press('button', 'Start');
  expect(run.setUp.mock.calls[0]![0]).toMatchObject({ agent: 'claude-code' });

  run.check.mockResolvedValue(isThere);
  await press('button', 'Check Codex again');
  expect(byRole('radiogroup', 'Agent for new threads')).toBeDefined();
});

it('says how an agent that is too old is updated, and offers it for no new thread until it is', async () => {
  const outdated = { what: 'Codex 0.1.0 is too old for apack, which needs 0.2.0 or newer', update: 'update-codex' };
  run.check.mockImplementation(async ({ agent }) =>
    agent === 'codex' ? { ok: true, value: { program: '/bin/codex', outdated } } : isThere,
  );
  await open();
  expect(says()).toContain(outdated.what);
  expect(says()).toMatch(/To update it, run:\s*update-codex/);
  expect(byRole('button', 'Copy the command to update Codex')).toBeDefined();
  expect(document.querySelector('[role="radiogroup"]')).toBeNull();

  run.check.mockResolvedValue(isThere);
  await press('button', 'Check Codex again');
  expect(says()).not.toContain('update-codex');
  expect(byRole('radiogroup', 'Agent for new threads')).toBeDefined();
});

it('finds the folders and sessions of an agent that is there by the time it is looked for again', async () => {
  const found = run.findFolders.getMockImplementation()!;
  run.findFolders.mockResolvedValue({ ok: true, value: [{ path: '/work/shop', sessions: { 'claude-code': 3 } }] });
  await open();
  await press('checkbox', 'shop');
  expect(says()).not.toContain('Codex session');

  run.findFolders.mockImplementation(found);
  await press('button', 'Check Codex again');
  expect(byRole('checkbox', 'shop').getAttribute('aria-checked')).toBe('true');
  await press('checkbox', 'site');
  await press('checkbox', '1 Codex session');
  await press('button', 'Start');
  expect(run.setUp).toHaveBeenCalledExactlyOnceWith({
    folders: ['/work/shop', '/work/site'],
    importFrom: ['codex'],
    agent: 'claude-code',
  });
});

it('goes by the look that began last, though one from before is answered after it', async () => {
  const { promise, resolve } = Promise.withResolvers();
  run.findFolders.mockReturnValueOnce(promise);
  await open();
  await press('button', 'Check Codex again');
  resolve({ ok: true, value: [{ path: '/work/site', sessions: { 'claude-code': 2 } }] });
  await settle();
  await press('checkbox', 'site');
  expect(byRole('checkbox', '1 Codex session')).toBeDefined();
});

it('can be left with nothing found and nobody there, and says what went wrong', async () => {
  run.check.mockResolvedValue(isNot);
  run.findFolders.mockResolvedValue({ ok: false, failure: { kind: 'failed', message: 'The disk is gone' } });
  run.setUp.mockResolvedValue({ ok: false, failure: { kind: 'failed', message: 'No room is left' } });
  await open();
  await press('button', 'Start');
  expect(run.setUp).toHaveBeenCalledExactlyOnceWith({ folders: [], importFrom: [], agent: undefined });
  expect(prompts.notices).toEqual([
    { kind: 'error', title: "Couldn't look for your folders", text: 'The disk is gone' },
    { kind: 'error', title: "Couldn't finish setting up apack", text: 'No room is left' },
  ]);
  expect(byRole('button', 'Start').matches(':disabled')).toBe(false);
});
