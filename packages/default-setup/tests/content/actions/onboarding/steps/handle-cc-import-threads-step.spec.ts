// Importing past Claude Code and Codex sessions into threads as onboarding asks: session files as each CLI writes them,
// in folders of this spec's own, read by the app's own readers and written to the in-memory database.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { services } from '../../../../_support/script-services.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadCommands, threadQueries } from '../../../../../src/features/threads/be/repository/index.ts';
import { action as importThreads } from '../../../../../src/content/actions/onboarding/steps/handle-cc-import-threads-step.ts';

let folder: string;
let threadId: IdOf;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'onboarding-import-'));
  vi.stubEnv('CLAUDE_CONFIG_DIR', path.join(folder, 'claude'));
  vi.stubEnv('CODEX_HOME', path.join(folder, 'codex'));
  threadId = threadCommands.create({ topic: 'Welcome', instructions: '' }).id;
  threadCommands.update(threadId, { context: { onboarding: { step: 'import-threads', threadId, data: {} } } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(folder, { recursive: true, force: true });
});

function session(file: string, lines: object[]) {
  fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
  fs.writeFileSync(path.join(folder, file), lines.map((line) => JSON.stringify(line)).join('\n') + '\n');
}

const claudeSession = () =>
  session('claude/projects/-work-shop/11111111-aaaa.jsonl', [
    { type: 'user', uuid: 'u1', cwd: '/work/shop', message: { role: 'user', content: 'Fix the basket total' } },
    // A tool's use has no text of its own, and its result comes back as the user's turn
    { type: 'assistant', uuid: 'a1', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Read', input: {} }] } },
    { type: 'user', uuid: 'u2', message: { role: 'user', content: [{ type: 'tool_result', content: 'file text' }] } },
    {
      type: 'assistant',
      uuid: 'a2',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'The total' },
          { type: 'text', text: 'is right now' },
        ],
      },
    },
  ]);
const codexSession = () =>
  session('codex/sessions/2026/12/01/rollout.jsonl', [
    { type: 'session_meta', payload: { id: '22222222-bbbb', cwd: '/work/api' } },
    {
      type: 'response_item',
      payload: { role: 'user', content: [{ type: 'input_text', text: '<environment_context>shell</environment_context>' }] },
    },
    { type: 'response_item', payload: { role: 'user', content: [{ type: 'input_text', text: 'Add a health check' }] } },
    { type: 'response_item', payload: { role: 'assistant', content: [{ type: 'output_text', text: 'Added at /health' }] } },
  ]);

const imported = () => threadQueries.all().filter((thread) => thread.id !== threadId);
const said = (id: IdOf) => threadQueries.messages(id).map(({ sender, text, context }) => ({ sender, text, ...(context && { context }) }));

it("imports each CLI's sessions with what was said, and offers them to continue", async () => {
  claudeSession();
  codexSession();

  expect(await importThreads({ threadId, response: ['cc', 'codex'] }, services)).toEqual({ success: true, step: 'pick-thread' });

  const claude = imported().find((thread) => thread.tags?.includes('claude-code'))!;
  expect(claude).toMatchObject({
    topic: '[shop] Fix the basket total',
    context: { claudeCode: { sessionId: '11111111-aaaa', cwd: '/work/shop' } },
  });
  expect(said(claude.id)).toEqual([
    { sender: 'user', text: 'Fix the basket total', context: { cliUuid: 'u1' } },
    { sender: 'assistant', text: '(tool use only)', context: { cliUuid: 'a1' } },
    { sender: 'assistant', text: 'The total\nis right now', context: { cliUuid: 'a2' } },
  ]);

  const codex = imported().find((thread) => thread.tags?.includes('codex'))!;
  expect(codex).toMatchObject({ topic: '[api] Add a health check', context: { codex: { threadId: '22222222-bbbb' } } });
  expect(said(codex.id)).toEqual([
    { sender: 'user', text: 'Add a health check' },
    { sender: 'assistant', text: 'Added at /health' },
  ]);
  expect(imported()).toHaveLength(2);
});

it('imports only the CLI that was picked, and a session once', async () => {
  claudeSession();
  codexSession();
  await importThreads({ threadId, response: ['cc'] }, services);
  await importThreads({ threadId, response: 'cc' }, services);
  expect(imported().map((thread) => thread.topic)).toEqual(['[shop] Fix the basket total']);
});

it('imports nothing when skipped', async () => {
  claudeSession();
  await importThreads({ threadId, response: 'skip' }, services);
  expect(imported()).toEqual([]);
});
