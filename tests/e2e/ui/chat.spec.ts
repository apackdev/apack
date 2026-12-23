// Chatting with an agent, end to end: what is sent from the composer reaches the agent's own process, and what the
// agent says, uses and asks for comes back to the thread. Each case runs with both agents, which are the fakes of
// `packages/default-setup/tests/_support/fake-agents`: a message is the script its agent acts out, so a case reads as
// what the user sends and what they then see
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test as base, expect, type AppDriver } from '@apackdev/testing';
import { installFakeAgents, type FakeAgents } from '../../../packages/default-setup/tests/_support/fake-agents/install.ts';

const AGENTS = ['Claude Code', 'Codex'] as const;
type AgentName = (typeof AGENTS)[number];

/** The chat as whoever uses it sees it */
function chatIn(app: AppDriver, page: Page) {
  const composer = page.locator('[data-onboarding-id="agent-chat-input"]');
  const messages = page.locator('[data-message-id]');
  return {
    composer,
    messages,
    /** The agent's own messages, which what it asks the user is among */
    replies: page.locator('[data-message-id][data-sender="assistant"]'),
    pause: composer.getByRole('button', { name: /^Pause/ }),
    /** Starts a conversation of its own with `agent` */
    async start(agent: AgentName) {
      await app.navigate('default-setup/threads');
      await page.getByRole('button', { name: /^New( thread)?$/ }).click();
      await expect(messages).toHaveCount(0);
      await composer.getByRole('button', { name: /^(Claude Code|Codex)$/ }).click();
      await page.getByRole('menuitem', { name: agent }).click();
      await expect(composer.getByRole('button', { name: agent })).toBeVisible();
    },
    async send(text: string) {
      await composer.locator('.ProseMirror').fill(text);
      await composer.locator('.ProseMirror').press('Enter');
      await expect(messages.and(page.locator('[data-sender="user"]')).filter({ hasText: text })).toBeVisible();
    },
  };
}

const test = base.extend<{ chat: ReturnType<typeof chatIn> }, { agents: FakeAgents & { folder: string } }>({
  agents: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright requires destructured fixture dependencies.
    async ({}, use) => {
      const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-chat-')));
      const folder = path.join(directory, 'work');
      fs.mkdirSync(folder);
      try {
        await use({ ...installFakeAgents(path.join(directory, 'agents')), folder });
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    },
    { scope: 'worker' },
  ],
  chat: async ({ app, appPage, agents, connection }, use) => {
    await app.waitForSurface('default-setup/threads');
    const pack = (await connection.loadedPacks()).find(({ id }) => id === 'default-setup')!;
    const saved = await connection.ask(
      'host/settings',
      {
        type: 'UPDATE_SETTINGS',
        target: { kind: 'feature', featureRef: 'default-setup/code' },
        path: ['cliPaths'],
        value: agents.paths,
      },
      { settingsCredential: await connection.openPackSettings(pack) },
    );
    expect(saved).toMatchObject({ type: 'ASK_ANSWERED' });
    await app.send('default-setup/code', { type: 'SET_BASE_DIRECTORY', path: agents.folder });
    await use(chatIn(app, appPage));
  },
});

test.skip(process.platform === 'win32', 'the fake agents are scripts whose first line names what runs them');

for (const agent of AGENTS) {
  test.describe(agent, () => {
    test('streams its reply, shows the tools it uses, and asks before it runs a command', async ({ chat, agents }) => {
      const go = `streamed-${agent}`;
      await chat.start(agent);
      await chat.send(`say Looking first then wait ${go} then read notes.txt then run make test then say All done`);

      // Said while the turn goes on: the agent waits for the spec from here
      await expect(chat.replies.getByText('Looking first')).toBeVisible();
      await expect(chat.pause).toBeVisible();
      agents.release(go);

      const request = chat.replies.filter({ hasText: 'wants to' });
      await expect(request).toContainText('make test');
      await request.getByRole('button', { name: /^(Approve|Allow)$/ }).click();

      await expect(chat.replies.getByText('All done')).toBeVisible();
      await expect(chat.pause).toBeHidden();
      const reply = chat.replies.filter({ hasText: 'Looking first' });
      await reply.getByRole('button', { name: 'make test' }).click();
      await expect(reply.getByText('ran make test')).toBeVisible();
      await expect(reply.getByText('the contents of notes.txt')).toBeVisible();
    });

    test('does not run what the user refuses, and waits for what they say next', async ({ chat }) => {
      await chat.start(agent);
      await chat.send('run rm -r build then say I went on');
      await chat.replies.getByRole('button', { name: 'Deny' }).click();
      await expect(chat.pause).toBeHidden();

      await chat.send('say Left alone');
      await expect(chat.replies.getByText('Left alone')).toBeVisible();
      await expect(chat.replies.getByText(/ran rm -r build|I went on/)).toHaveCount(0);
    });

    test('takes a message sent during a turn once the turn is over', async ({ chat, agents }) => {
      const go = `queued-${agent}`;
      await chat.start(agent);
      await chat.send(`say The first then wait ${go}`);
      await expect(chat.replies.getByText('The first')).toBeVisible();

      await chat.send('say The second');
      await expect(chat.messages.filter({ hasText: 'say The second' }).getByTitle('Cancel queued message')).toBeAttached();
      await expect(chat.replies.getByText('The second')).toHaveCount(0);

      agents.release(go);
      await expect(chat.replies.getByText('The second')).toBeVisible();
      await expect(chat.messages.getByTitle('Cancel queued message')).toHaveCount(0);
      await expect(chat.pause).toBeHidden();
    });

    test('stops when it is told to, and answers the next message', async ({ chat }) => {
      await chat.start(agent);
      await chat.send('say Under way then wait for ever then say Never said');
      await expect(chat.replies.getByText('Under way')).toBeVisible();

      await chat.pause.click();
      await expect(chat.pause).toBeHidden();

      await chat.send('say Here again');
      await expect(chat.replies.getByText('Here again')).toBeVisible();
      await expect(chat.replies.getByText('Never said')).toHaveCount(0);
    });

    // TODO(agents): true once chat calls the agent itself, instead of through a flow
    test.fail('answers a message sent while the flow engine is stopped', async ({ app, chat }) => {
      await chat.start(agent);
      await app.send('default-setup/brain', { type: 'KILL_BRAIN' });
      try {
        await chat.send('say Still here');
        await expect(chat.replies.getByText('Still here')).toBeVisible();
      } finally {
        await app.send('default-setup/brain', { type: 'RESTART_BRAIN' });
      }
    });
  });
}
