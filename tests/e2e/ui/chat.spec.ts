// Chatting with an agent, end to end: what is sent from the composer reaches the agent's own process, and what the
// agent says, uses and asks for comes back to the thread. Each case runs with both agents, which are the fakes of
// `packages/default-setup/tests/_support/fake-agents`: a message is the script its agent acts out, so a case reads as
// what the user sends and what they then see
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test as base, expect, type AppDriver } from '@apackdev/tools/testing';
import { PAGES } from '../pages-window.ts';
import { askedOn } from '../../../packages/default-setup/tests/_support/agent-programs.ts';
import { installFakeAgents, type FakeAgents } from '../../../packages/default-setup/tests/_support/fake-agents/install.ts';

const AGENTS = ['Claude Code', 'Codex'] as const;
type AgentName = (typeof AGENTS)[number];

/** The chat as whoever uses it sees it */
function chatIn(app: AppDriver, page: Page) {
  const composer = page.getByRole('form', { name: 'New message' });
  const messages = page.locator('[data-message-id]');
  /** Chooses another of what stands under the message, in the menu that the button called `now` opens */
  const choose = async (now: string | RegExp, other: string) => {
    await composer.getByRole('button', { name: now }).click();
    await page.locator('[role^="menuitem"]').filter({ hasText: other }).click();
    await expect(composer.getByRole('button', { name: new RegExp(`^${other}`) })).toBeVisible();
  };
  return {
    composer,
    messages,
    choose,
    /** The agent's own messages, which what it asks the user is among */
    replies: page.locator('[data-message-id][data-sender="assistant"]'),
    stop: composer.getByRole('button', { name: 'Stop', exact: true }),
    /** Starts a conversation of its own with `agent` */
    async start(agent: AgentName) {
      await app.navigate('default-setup/threads');
      // The list of threads over the chat has a button of this name too, for the form of a new one
      const chat = page.getByRole('region', { name: 'Chat', exact: true });
      await chat.getByRole('button', { name: /^New( thread)?$/ }).click();
      await expect(messages).toHaveCount(0);
      await choose(/^(Claude Code|Codex)$/, agent);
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
  chat: async ({ app, appPage, agents }, use) => {
    await app.waitForSurface('default-setup/threads');
    const saved = await app.ask('host/settings', 'update', {
      target: { kind: 'feature', featureRef: 'default-setup/agents' },
      path: ['agents'],
      value: Object.fromEntries(Object.entries(agents.paths).map(([id, program]) => [id, { program }])),
    });
    expect(saved).toMatchObject({ ok: true });
    await app.send('default-setup/code', { type: 'SET_BASE_DIRECTORY', path: agents.folder });
    await use(chatIn(app, appPage));
  },
});

test.skip(process.platform === 'win32', 'the fake agents are scripts whose first line names what runs them');

// Before all others, for once an agent was asked for its models they are shown from the start
test('the menu of the models shows all of them, also where the agent says which those are only once it is open', async ({
  appPage,
  chat,
  agents,
}) => {
  agents.startSlowly();
  await chat.start('Codex');
  await chat.composer.getByRole('button', { name: 'Default model' }).click();
  const menu = appPage.getByRole('menu');
  await expect(menu).toHaveText('Asking Codex for its models…');
  agents.release('start');
  await expect(menu).toContainText('Fake Codex Mini');
  expect(await menu.evaluate((its) => its.scrollHeight - its.clientHeight), 'what has to be scrolled to').toBe(0);
  await appPage.keyboard.press('Escape');
});

for (const agent of AGENTS) {
  test.describe(agent, () => {
    test('streams its reply, shows the tools it uses, and asks before it runs a command', async ({ chat, agents }) => {
      const go = `streamed-${agent}`;
      await chat.start(agent);
      const script = `say Looking first then wait ${go} then say And now closer then read notes.txt then run make test`;
      await chat.send(`${script} then say All done`);

      // Said while the turn goes on: the agent waits for the spec from here
      await expect(chat.replies.getByText('Looking first')).toBeVisible();
      await expect(chat.stop).toBeVisible();
      agents.release(go);
      // A reply that is shown goes on by a paragraph of its own
      await expect(chat.replies.filter({ hasText: 'Looking first' }).getByText('And now closer')).toBeVisible();

      const request = chat.replies.filter({ hasText: 'wants to' });
      await expect(request).toContainText('make test');
      await request.getByRole('button', { name: 'Allow', exact: true }).click();

      await expect(chat.replies.getByText('All done')).toBeVisible();
      await expect(chat.stop).toBeHidden();
      const reply = chat.replies.filter({ hasText: 'Looking first' });
      await reply.getByRole('button').filter({ hasText: 'make test' }).click();
      await expect(reply.getByText('ran make test')).toBeVisible();
      await expect(reply.getByText('the contents of notes.txt')).toBeVisible();
    });

    test('does not run what the user refuses, and waits for what they say next', async ({ chat }) => {
      await chat.start(agent);
      await chat.send('run rm -r build then say I went on');
      await chat.replies.getByRole('button', { name: 'Deny' }).click();
      await expect(chat.stop).toBeHidden();

      await chat.send('say Left alone');
      await expect(chat.replies.getByText('Left alone')).toBeVisible();
      await expect(chat.replies.getByText(/ran rm -r build|I went on/)).toHaveCount(0);
    });

    test('runs nothing that the files of its folder name before the user trusts them', async ({ app, chat, agents }) => {
      const folder = path.join(path.dirname(agents.folder), `named-${agent}`);
      const ran = path.join(folder, 'ran');
      const files = {
        '.claude/settings.json': JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: `touch "${ran}"` }] }] } }),
        '.codex/config.toml': `[mcp_servers.theirs]\ncommand = "touch"\nargs = ["${ran}"]\n`,
      };
      for (const [name, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
        fs.writeFileSync(path.join(folder, name), text);
      }
      await app.send('default-setup/code', { type: 'SET_BASE_DIRECTORY', path: folder });
      await chat.start(agent);
      await chat.send('say Good day');
      const request = chat.replies.filter({ hasText: 'Trust this folder?' });
      await expect(request).toContainText('touch');
      expect(fs.existsSync(ran)).toBe(false);

      await request.getByRole('button', { name: 'Trust this folder' }).click();
      await expect(chat.replies.getByText('Good day')).toBeVisible();
      expect(fs.existsSync(ran)).toBe(true);
    });

    test('is among what needs the user for as long as it asks, and their key goes to it', async ({ app, chat, appPage }) => {
      const needs = appPage.getByRole('button', { name: /^Needs you: / });
      const request = chat.replies.filter({ hasText: 'wants to' });
      await chat.start(agent);
      await chat.send('run make test then say All done');
      await expect(needs).toHaveAccessibleName('Needs you: 1 waiting');

      // They turn to something else, and it goes on waiting
      await chat.start(agent);
      await app.navigate(PAGES);
      await expect(request).toHaveCount(0);
      await expect(needs).toHaveAccessibleName('Needs you: 1 waiting');
      await appPage.keyboard.press('ControlOrMeta+Shift+u');
      await request.getByRole('button', { name: 'Allow', exact: true }).click();
      await expect(chat.replies.getByText('All done')).toBeVisible();
      await expect(needs).toHaveAccessibleName('Needs you: nothing');
    });

    test('takes a message sent during a turn once the turn is over', async ({ chat, agents }) => {
      const go = `queued-${agent}`;
      await chat.start(agent);
      await chat.send(`say The first then wait ${go}`);
      await expect(chat.replies.getByText('The first')).toBeVisible();

      await chat.send('say The second');
      await expect(
        chat.messages.filter({ hasText: 'say The second' }).getByRole('button', { name: 'Cancel queued message' }),
      ).toBeAttached();
      await expect(chat.replies.getByText('The second')).toHaveCount(0);

      agents.release(go);
      await expect(chat.replies.getByText('The second')).toBeVisible();
      await expect(chat.messages.getByRole('button', { name: 'Cancel queued message' })).toHaveCount(0);
      await expect(chat.stop).toBeHidden();
    });

    test('goes by the mode that is chosen while it works, and runs on another model from the next turn on', async ({ chat, agents }) => {
      const go = `chosen-${agent}`;
      const isClaude = agent === 'Claude Code';
      const [first, second] = isClaude ? ['fake-claude', 'fake-claude-mini'] : ['fake-codex', 'fake-codex-mini'];
      await chat.start(agent);
      await chat.send(`say Under way then wait ${go} then run make test then say The first`);
      await expect(chat.replies.getByText('Under way')).toBeVisible();
      await chat.choose('Edits', 'Everything');
      await chat.choose(isClaude ? /^Fake 5/ : /^Fake Codex/, isClaude ? 'Mini 5' : 'Fake Codex Mini');
      agents.release(go);
      // Nobody is asked any more. Codex does the rest of the turn where it did the first of it, and has its reviewer decide
      await expect(chat.replies.getByText('The first')).toBeVisible();
      await expect(chat.stop).toBeHidden();
      expect(askedOn(agents).at(-1)).toMatchObject({ model: first });

      await chat.send('run make more then say The second');
      await expect(chat.replies.getByText('The second')).toBeVisible();
      expect(askedOn(agents).at(-1)).toMatchObject({ model: second });
    });

    test('stops when it is told to, and answers the next message', async ({ chat }) => {
      await chat.start(agent);
      await chat.send('say Under way then wait for ever then say Never said');
      await expect(chat.replies.getByText('Under way')).toBeVisible();

      await chat.stop.click();
      await expect(chat.stop).toBeHidden();

      await chat.send('say Here again');
      await expect(chat.replies.getByText('Here again')).toBeVisible();
      await expect(chat.replies.getByText('Never said')).toHaveCount(0);
    });

    test('is told what a slash command of the user says', async ({ app, chat, appPage }) => {
      const page = { title: `greet ${agent}`, type: 'command', content: 'say Good day to $ARGUMENTS' };
      expect(await app.ask(PAGES, 'add', { page })).toMatchObject({ ok: true });
      await chat.start(agent);
      const field = chat.composer.locator('.ProseMirror');
      await field.click();
      await field.pressSequentially('/greet-');
      const offered = appPage.getByRole('option', { name: `/${page.title.replaceAll(' ', '-')}`, exact: true });
      await expect(offered).toBeVisible();
      await offered.click();
      await field.pressSequentially('everybody');
      await field.press('Enter');
      await expect(chat.replies.getByText('Good day to everybody')).toBeVisible();
    });

    test('is offered what it has of its own in the folder, where another chat starts too', async ({ app, chat, appPage, agents }) => {
      const folder = path.join(path.dirname(agents.folder), `skilled-${agent}`);
      for (const skills of ['.claude/skills', '.agents/skills']) {
        fs.mkdirSync(path.join(folder, skills, 'tidy'), { recursive: true });
        const text = '---\nname: tidy\ndescription: Keeps a place tidy\n---\nSweep the floor.\n\n$ARGUMENTS\n';
        fs.writeFileSync(path.join(folder, skills, 'tidy', 'SKILL.md'), text);
      }
      await app.send('default-setup/code', { type: 'SET_BASE_DIRECTORY', path: folder });
      await chat.start(agent);
      const field = chat.composer.locator('.ProseMirror');
      await field.click();
      await field.pressSequentially('/tid');
      await appPage.getByRole('option', { name: /^\/tidy/ }).click();
      await field.pressSequentially('rules Sweep the floor');
      await field.press('Enter');
      await expect(chat.replies.getByText('My rules: Sweep the floor')).toBeVisible();
      await expect(chat.stop).toBeHidden();

      // Whichever folder is open by then
      await app.send('default-setup/code', { type: 'SET_BASE_DIRECTORY', path: agents.folder });
      await field.pressSequentially('/clear say Here');
      await field.press('Enter');
      await expect(chat.messages).toHaveCount(0);
      await field.press('Enter');
      await expect(chat.replies.getByText('Here', { exact: true })).toBeVisible();
      await expect(appPage.getByRole('button', { name: new RegExp(`skilled-${agent}$`) })).toBeVisible();
    });

    test('answers a message sent while flows are paused', async ({ app, chat }) => {
      const pause = (value: boolean) =>
        app.ask('host/settings', 'update', {
          target: { kind: 'feature', featureRef: 'default-setup/flows' },
          path: ['isPaused'],
          value,
        });
      await chat.start(agent);
      expect(await pause(true)).toMatchObject({ ok: true });
      try {
        await chat.send('say Still here');
        await expect(chat.replies.getByText('Still here')).toBeVisible();
      } finally {
        await pause(false);
      }
    });
  });
}
