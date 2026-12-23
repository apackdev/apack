// What the Claude Code slash commands say of the CLI's sign-in and its saved sessions, with the CLI's answers stood in
import { describe, expect, it, vi } from 'vitest';
import { mockService } from '@apackdev/testing/harness';
import { services } from '../../../_support/script-services.ts';
import type { Services } from '../../../../src/replaced/services.ts';
import { threadQueries } from '../../../../src/features/threads/be/repository/index.ts';
import { cliService } from '#features/code/be/services/cli.ts';
import { action as authStatus } from '../../../../src/content/actions/claude-code/auth-status.ts';
import { action as runCommand } from '../../../../src/content/actions/claude-code/cc-command.ts';
import { action as sessionOps } from '../../../../src/content/actions/claude-code/cc-session-ops.ts';
import { claudeThread } from '../_support/stand-in-claude.ts';

type ClaudeCode = Services['cli']['claudeCode'];

const standInCli = (claudeCode: Partial<ClaudeCode>) =>
  mockService<Services, 'cli'>('cli', {
    ...cliService,
    claudeCode: { ...cliService.claudeCode, version: async () => '2.0.0', ...claudeCode },
  });

describe('whether Claude Code is signed in', () => {
  it.each([
    ['an API key', { authenticated: true }, true],
    ['a Claude subscription', { loggedIn: true }, true],
    ['nothing', { authenticated: false, loggedIn: false }, false],
  ])('with %s', async (_with, answer, signedIn) => {
    standInCli({ authStatus: async () => answer });

    expect(await authStatus({}, services)).toMatchObject({ success: true, authenticated: signedIn });
    const { text } = await runCommand({ command: 'cc-stats' }, services);
    expect(text).toContain(signedIn ? 'Auth: authenticated' : 'Auth: not authenticated');
  });
});

describe('a saved session', () => {
  const transcript = [
    { type: 'user', uuid: 'u-1', message: { role: 'user', content: 'What is here?' } },
    {
      type: 'assistant',
      uuid: 'a-1',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'A repository.' },
          { type: 'tool_use', name: 'Read' },
        ],
      },
    },
    { type: 'user', uuid: 'u-2', message: { role: 'user', content: [{ type: 'tool_result', content: 'a file' }] } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Read' }] } },
    { type: 'summary', summary: 'not something said' },
  ];

  it("is looked for in the thread's own folder", async () => {
    const viewSession = vi.fn<ClaudeCode['viewSession']>(async () => transcript);
    standInCli({ viewSession });

    await runCommand({ command: 'cc-sessions', text: 'session-1', threadId: claudeThread('/the-project') }, services);

    expect(viewSession).toHaveBeenCalledWith('session-1', { cwd: '/the-project' });
  });

  it('is resumed as the messages it holds, each named by its line', async () => {
    const modifiedAt = new Date(0);
    standInCli({
      listSessions: async () => [
        { id: 'session-1', file: '/sessions/session-1.jsonl', cwd: '/the-project', title: 'Look around', modifiedAt, size: 1 },
      ],
      viewSession: async () => transcript,
    });
    const threadId = claudeThread('/the-project');

    await sessionOps({ command: 'cc-resume', text: 'look around', threadId }, services);

    const said = threadQueries
      .messages(threadId)
      .filter((message) => message.sender === 'user' || message.context?.cliUuid || message.text === '(tool use only)');
    expect(said.map(({ sender, text, forkable, context }) => ({ sender, text, forkable, line: context?.cliUuid }))).toEqual([
      { sender: 'user', text: 'What is here?', forkable: false, line: 'u-1' },
      { sender: 'assistant', text: 'A repository.', forkable: true, line: 'a-1' },
      { sender: 'assistant', text: '(tool use only)', forkable: false, line: undefined },
    ]);
    expect(threadQueries.byId(threadId)).toMatchObject({
      topic: 'Look around',
      context: { claudeCode: { sessionId: 'session-1' } },
    });
  });
});
