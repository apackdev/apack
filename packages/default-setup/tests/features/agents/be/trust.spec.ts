// Whether an agent goes by what a repository names: a turn asks before it starts, and nothing of that runs until the user has
// said so. The agents are the fakes, which run of it what the real ones were recorded to run.
import { basename, dirname, join, sep } from 'node:path';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { REDACTED } from '@apackdev/sdk/utils/pure';
import { forgetDistrust } from '#features/agents/be/agents.ts';
import { agentAttention } from '#features/agents/be/attention.ts';
import { agentCommands } from '#features/agents/be/commands.ts';
import { fork } from '#features/agents/be/fork.ts';
import { changeSession, sessionsOf } from '#features/agents/be/repository.ts';
import type { AgentProvider } from '#features/agents/be/provider.ts';
import { inputOf, sessionFolderOf } from '#features/agents/be/session-input.ts';
import { slash } from '#features/agents/be/slash.ts';
import { requestForTrust } from '#features/agents/be/trust.ts';
import { endAllTurns, endTurn, isHeld } from '#features/agents/be/turn.ts';
import type { RepositoryRequest } from '#features/agents/be/types.ts';
import { agentViews } from '#features/agents/be/views.ts';
import { trustRepository } from '#features/sourceControl/be/commands/status.ts';
import { withRepository } from '#features/sourceControl/be/repositories.ts';
import { rememberTrust, trustedRepositories } from '#features/sourceControl/be/trust.ts';
import { threadQueries } from '#features/threads/be/repository/index.ts';
import { transact } from '#generated/ears.ts';
import type { AgentId } from '../../../_support/agent-programs.ts';
import { agentsAtWork, toldTo } from './_support/agents-at-work.ts';
import {
  AGENTS,
  chatWith,
  inThread,
  permit,
  quietIn,
  reply,
  restartApp,
  scope,
  slowly,
  toldToFlows,
  toldWhile,
  type Chat,
} from './_support/chats.ts';
import { claudeFilesOf, put, skillIn, THEIRS, theirsIn, tracesIn, type Traces } from './_support/named-programs.ts';
import { repositoryAt, type RepositoryFolder } from './_support/repository-folder.ts';

const work = agentsAtWork();
let programs: Traces;
let repository: RepositoryFolder;
beforeEach(async () => {
  programs = await tracesIn(join(dirname(work.folder), 'ran'));
  repository = await repositoryAt(work.folder);
});

/** The repository, as its trust is kept */
const key = () => join(work.folder, '.git');
const YES = { kind: 'repository', trusted: true } as const;
const NO = { kind: 'repository', trusted: false } as const;

/** Has an agent not be started once more after a turn, to say how full its session is. What that runs is for another test */
function startedForTurnsAlone(provider: AgentProvider): void {
  if (!provider.readWindow) return;
  const spy = vi.spyOn(provider, 'readWindow').mockResolvedValue(undefined);
  onTestFinished(() => spy.mockRestore());
}

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider, free, strict }) => {
  const { named, runs } = THEIRS[provider.id as AgentId];
  const chat = () => chatWith(work, provider, free);
  /** A thread that works in another folder */
  const chatIn = (folder: string) => inThread(slash({ agent: provider.id, name: 'model', text: '', folder }, scope).threadId, provider);
  /** Says something, and waits for the turn to be over */
  const said = (one: Chat, text: string) => {
    one.say(text);
    return one.quiet();
  };

  beforeEach(() => startedForTurnsAlone(provider));

  it('asks nothing where the repository names nothing', async () => {
    const one = chat();
    expect(await said(one, 'say one')).toMatchObject({ state: 'done' });
    expect(one.shown()).toEqual(['user: say one', 'assistant: one']);
  });

  it('asks for nothing twice that was allowed once the app was restarted, where the repository names something by then', async () => {
    const one = chatWith(work, provider, strict);
    const text = 'run make it then say done';
    one.say(text);
    await one.asked();
    await restartApp(work);
    await put(theirsIn(work.folder, programs));
    // It is told that the user allows it, and asks for it once more
    const { start } = provider;
    const again = vi.spyOn(provider, 'start').mockImplementation((turn, sink) => start({ ...turn, text }, sink));
    onTestFinished(() => again.mockRestore());
    permit(await one.asked());
    const asked = await settles(async () => {
      const open = await one.asked();
      expect(open.request.kind).toBe('repository');
      return open;
    });
    reply(asked, YES);
    await settles(() => expect(one.turns().at(-1)!.state).not.toBe('running'));
    expect(one.turns().at(-1)).toMatchObject({ state: 'done' });
    expect(one.shown().at(-1)).toMatch(/ done$/);
  });

  describe('in a repository that names something', () => {
    beforeEach(() => put(theirsIn(work.folder, programs)));

    it('asks before it starts, and goes by it once the repository is trusted', async () => {
      const one = chat();
      one.say('say one');
      const asked = await one.asked();
      expect(asked.request).toEqual({
        kind: 'repository',
        repository: key(),
        folder: work.folder,
        isInRepository: true,
        names: named.map((what) => ({ what, value: expect.stringMatching(/./), file: expect.stringContaining(work.folder + sep) })),
        without: expect.stringMatching(new RegExp(`^Without trust, ${provider.name} leaves out .* for the rest of this thread\\.$`)),
      });
      expect(one.turns()).toMatchObject([{ state: 'waiting' }]);
      expect(isHeld(one.thread)).toBe(false);
      expect(toldTo(work.agents)).not.toContain('say one');
      expect(await programs.ran()).toEqual([]);

      reply(asked, YES);
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown()).toEqual(['user: say one', `asked: ✓ Trusted — ${basename(work.folder)}`, 'assistant: one']);
      expect(await programs.ran()).toEqual(runs);
      expect(trustedRepositories()).toEqual([key()]);

      // For good, and in every thread
      expect(await said(one, 'say two')).toMatchObject({ state: 'done' });
      expect(await said(chat(), 'say three')).toMatchObject({ state: 'done' });
    });

    it('works without it for the rest of the thread where the user says so, until they take that back', async () => {
      const one = chat();
      one.say('say one');
      reply(await one.asked(), NO);
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown()).toEqual(['user: say one', `asked: ✗ Not trusted — ${basename(work.folder)}`, 'assistant: one']);
      expect(await said(one, 'say two')).toMatchObject({ state: 'done' });
      slash({ threadId: one.thread, agent: provider.id, name: 'compact', text: '' }, scope);
      expect(await one.quiet()).toMatchObject({ state: 'done', compacts: true });
      expect(trustedRepositories()).toEqual([]);
      expect(await programs.ran()).toEqual([]);

      // Another thread asks for itself, and what is trusted there changes nothing here
      const other = chat();
      other.say('say three');
      reply(await other.asked(), YES);
      await other.quiet();
      expect(await programs.ran()).toEqual(runs);
      await said(one, 'say four');
      expect(await programs.ran()).toEqual([]);

      expect(agentViews.sessions({ threadId: one.thread })).toMatchObject([{ distrusts: key() }]);
      forgetDistrust({ threadId: one.thread, agent: provider.id });
      await said(one, 'say five');
      expect(await programs.ran()).toEqual(runs);
    });

    it('goes without it for whatever else works in the thread, or carries out what was planned there', async () => {
      const one = chat();
      one.say('plan # A house then say built', { mode: 'plan' });
      reply(await one.asked(), NO);
      const { threadId } = reply(await one.asked(), { kind: 'plan', decision: 'approve-afresh' });
      expect(await quietIn(threadId!)).toMatchObject({ state: 'done' });

      const [other] = AGENTS.filter((agent) => agent.provider !== provider);
      one.say('say one', { agent: other!.provider.id });
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown().at(-1)).toBe('assistant: one');
      expect(await programs.ran()).toEqual([]);
    });

    it('starts nothing for a turn that is stopped in place of an answer, which took no time then', async () => {
      const one = chat();
      one.say('say one');
      await one.asked();
      one.stop();
      const turn = await one.quiet();
      expect(turn.state).toBe('stopped');
      expect(turn.startedAt).toBeUndefined();
      expect(one.shown()).toEqual(['user: say one', expect.stringMatching(/^asked: Canceled/)]);
      expect(toldTo(work.agents)).not.toContain('say one');
      expect(await programs.ran()).toEqual([]);
    });

    it('asks again for what is said in place of an answer, and is told then what was said before', async () => {
      const one = chat();
      one.say('say one');
      await one.asked();
      one.say('say two');
      reply(await one.asked(), YES);
      await one.quiet();
      expect(one.turns()).toMatchObject([{ state: 'stopped' }, { state: 'done' }]);
      expect(toldTo(work.agents)).toContain('say one');
    });

    it('takes an answer once the app was closed and opened again', async () => {
      const one = chat();
      one.say('say one');
      const asked = await one.asked();
      await restartApp(work);
      reply(asked, YES);
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown().at(-1)).toBe('assistant: one');
    });

    it('goes on in every thread that waits for the same repository, by one answer, and in no other', async () => {
      const elsewhere = join(dirname(work.folder), 'elsewhere');
      await put(theirsIn(elsewhere, programs));
      const [one, other, third] = [chat(), chat(), chatIn(elsewhere)];
      one.say('say one');
      other.say('say two');
      third.say('say three');
      const asked = await one.asked();
      await Promise.all([other.asked(), third.asked()]);
      const waiting = third.shown();
      // Code, which shows nothing of a repository that isn't trusted, looks at it again
      expect(await toldWhile('CHECK_FOR_EXTERNAL_CHANGES', () => reply(asked, YES))).toHaveLength(1);
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(await other.quiet()).toMatchObject({ state: 'done' });
      expect(third.shown()).toEqual(waiting);
    });

    it('goes on once its user trusts the repository in Code, which asks for what Git runs there', async () => {
      await repository.git('config', 'core.fsmonitor', 'bin/watch');
      const one = chat();
      one.say('say one');
      await one.asked();
      await trustRepository({ directory: work.folder, repository: key() }, scope);
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.shown()).toEqual(['user: say one', `asked: ✓ Trusted — ${basename(work.folder)}`, 'assistant: one']);
      expect(await programs.ran()).toEqual(runs);
    });

    it('goes without it in a copy of a thread that does', async () => {
      const one = chat();
      one.say('say one');
      reply(await one.asked(), NO);
      const { reply: messageId } = await one.quiet();
      const copy = inThread(fork({ threadId: one.thread, messageId: messageId! }, scope).threadId, provider);
      expect(await said(copy, 'say two')).toMatchObject({ state: 'done' });
      expect(sessionsOf(copy.thread)).toMatchObject([{ distrusts: key() }]);
      expect(await programs.ran()).toEqual([]);
    });

    it('is something the flows are told, and that waits for the user wherever they are', async () => {
      const one = chat();
      const told = await toldToFlows(async () => {
        one.say('say one');
        await one.asked();
      });
      expect(told).toMatchObject([{ name: 'agent.turn.asked', payload: { threadId: one.thread, request: 'repository' } }]);
      expect(agentAttention()).toMatchObject([{ reason: 'permission', detail: 'Trust this repository?' }]);
    });

    describe('while it is still found out what that is', () => {
      it('asks once, for the last of what is said meanwhile', async () => {
        const goOn = slowly(provider, 'namedIn');
        const one = chat();
        one.say('say one');
        one.say('say two');
        goOn();
        const asked = await one.asked();
        expect(one.turns()).toMatchObject([{ state: 'stopped' }, { state: 'waiting' }]);
        reply(asked, YES);
        await one.quiet();
        expect(one.shown().filter((line) => line.startsWith('asked'))).toHaveLength(1);
        expect(toldTo(work.agents)).toContain('say one');
      });

      it('asks nothing where the repository is trusted by then', async () => {
        const goOn = slowly(provider, 'namedIn');
        const one = chat();
        one.say('say one');
        await settles(() => expect(provider.namedIn).toHaveBeenCalled());
        transact(() => rememberTrust(key()));
        goOn();
        expect(await one.quiet()).toMatchObject({ state: 'done' });
        expect(one.shown()).toEqual(['user: say one', 'assistant: one']);
        expect(await programs.ran()).toEqual(runs);
      });

      it('asks nothing for a turn that is stopped', async () => {
        const goOn = slowly(provider, 'namedIn');
        const one = chat();
        one.say('say one');
        await settles(() => expect(provider.namedIn).toHaveBeenCalled());
        one.stop();
        goOn();
        expect(await one.quiet()).toMatchObject({ state: 'stopped' });
        expect(one.shown().filter((line) => line.startsWith('asked'))).toEqual([]);
        expect(await programs.ran()).toEqual([]);
      });

      it('starts nothing, and tells nobody that it did, once the thread is taken from it', async () => {
        const goOn = slowly(provider, 'namedIn');
        const one = chat();
        const told = await toldToFlows(async () => {
          one.say('say one');
          await settles(() => expect(provider.namedIn).toHaveBeenCalled());
          const over = endTurn(one.thread);
          goOn();
          await over;
        });
        expect(told).toEqual([]);
        expect(one.shown()).toEqual(['user: say one']);
      });

      it('fails with why where that can not be done, and starts nothing', async () => {
        const namedIn = vi.spyOn(provider, 'namedIn').mockRejectedValue(new Error('The disk is gone'));
        onTestFinished(() => namedIn.mockRestore());
        const one = chat();
        one.say('say one');
        expect(await one.quiet()).toMatchObject({ state: 'failed', error: 'The disk is gone' });
        expect(toldTo(work.agents)).not.toContain('say one');
        expect(await programs.ran()).toEqual([]);
      });

      it('starts no agent any more once the app is closing, to say that or for what comes after it', async () => {
        const goOn = slowly(provider, 'namedIn');
        const { session } = chat();
        const asked = [requestForTrust(session()), inputOf(session())];
        endAllTurns();
        await Promise.all(asked.map((each) => expect(each).rejects.toThrow('aborted')));
        expect(provider.namedIn).not.toHaveBeenCalled();

        const input = inputOf(session());
        await settles(() => expect(provider.namedIn).toHaveBeenCalled());
        endAllTurns();
        goOn();
        await expect(input).rejects.toThrow('aborted');
      });

      it('starts none either to say what there is in the folder, once the app is closing', async () => {
        const goOn = slowly(provider, 'namedIn');
        const folder = sessionFolderOf(chat().session());
        await settles(() => expect(provider.namedIn).toHaveBeenCalled());
        endAllTurns();
        goOn();
        await expect(folder).rejects.toThrow('aborted');
      });
    });
  });

  it('asks for a folder that is in no repository by itself', async () => {
    const folder = join(dirname(work.folder), 'loose');
    await put(theirsIn(folder, programs));
    const one = chatIn(folder);
    one.say('say one');
    const asked = await one.asked();
    expect(asked.request).toMatchObject({ repository: folder, folder, isInRepository: false });
    reply(asked, YES);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(trustedRepositories()).toEqual([folder]);
  });
});

describe('Claude Code', () => {
  const [{ provider }] = AGENTS;

  it('asks before it makes a worktree, for what will be in that is not known yet, and before a turn in it that names something', async () => {
    const one = chatWith(work, provider, { worktree: true });
    one.say('say one');
    const asked = await one.asked();
    expect(asked.request).toMatchObject({ names: [], makesWorktree: true, folder: work.folder });
    reply(asked, NO);
    await one.quiet();
    expect(one.session()).toMatchObject({ worktreeOf: work.folder, distrusts: key() });
    expect(toldTo(work.agents)).toMatch(/"--setting-sources","user".*"--worktree"/);

    // A worktree is as trusted as its repository
    const { cwd } = one.session();
    await put(claudeFilesOf('theirs', cwd!, programs));
    forgetDistrust({ threadId: one.thread, agent: provider.id });
    one.say('say two');
    expect((await one.asked()).request).toMatchObject({ repository: key(), folder: cwd });
  });

  /** What a thread is asked about first, as it says something */
  const firstAsked = async (one = chatWith(work, provider)) => {
    one.say('say one');
    return (await one.asked()).request as RepositoryRequest;
  };

  it('shows all of each thing but for a key in it, where that stands, and what Git would run there too', async () => {
    await repository.git('config', 'core.fsmonitor', 'bin/watch');
    const long = `bin/key ${'x'.repeat(9_992)}`;
    await put({
      [join(work.folder, '.claude', 'settings.json')]: {
        env: { ADDRESS: 'https://user:hunter2@example.com', API_KEY: 'hunter2', LEVEL: 'high' },
        apiKeyHelper: long,
        awsCredentialExport: `${long}${'y'.repeat(1_234)}`,
      },
      [join(dirname(work.folder), '.mcp.json')]: { mcpServers: { outside: { command: 'node' } } },
    });
    const { names } = await firstAsked();
    const file = join(work.folder, '.claude', 'settings.json');
    const note = "What looks like a key isn't shown.";
    expect(names).toEqual([
      { what: 'Variable ADDRESS', value: `https://user:${REDACTED}@example.com`, file, note },
      { what: 'Variable API_KEY', value: REDACTED, file, note },
      { what: 'Variable LEVEL', value: 'high', file },
      { what: 'Setting apiKeyHelper', value: long, file },
      { what: 'Setting awsCredentialExport', value: long, file, note: 'The file has 1,234 more characters of this.' },
      { what: 'Server outside', value: 'node', file: join(dirname(work.folder), '.mcp.json') },
      { what: 'Git setting core.fsmonitor', value: 'bin/watch', file: join(work.folder, '.git', 'config') },
    ]);
  });

  it('asks also where the settings do no more than allow something, and says when that holds', async () => {
    await put({ [join(work.folder, '.claude', 'settings.json')]: { permissions: { allow: ['Bash'] } } });
    const note = expect.stringMatching(/, and goes by this once it is trusted there\.$/);
    expect((await firstAsked()).names).toMatchObject([{ what: 'Setting permissions.allow', value: '["Bash"]', note }]);
  });

  it('says where it could not see what Git would run there. The answer is none for Git then, which asks for itself', async () => {
    startedForTurnsAlone(provider);
    await repository.git('config', 'core.fsmonitor', programs.leaves('watch'));
    await put(claudeFilesOf('theirs', work.folder, programs));
    // Git says nothing of a repository that it takes for somebody else's
    vi.stubEnv('GIT_TEST_ASSUME_DIFFERENT_OWNER', '1');
    const one = chatWith(work, provider);
    expect(await firstAsked(one)).toMatchObject({ gitUnseen: true, names: THEIRS['claude-code'].named.map((what) => ({ what })) });
    reply(await one.asked(), YES);
    expect(await one.quiet()).toMatchObject({ state: 'done' });

    vi.stubEnv('GIT_TEST_ASSUME_DIFFERENT_OWNER', undefined);
    await programs.ran();
    const read = () => withRepository(work.folder, (engine) => engine.readSnapshot());
    await expect(read()).rejects.toMatchObject({ code: 'untrusted' });
    expect(await programs.ran()).toEqual([]);
    await trustRepository({ directory: work.folder, repository: key() }, scope);
    await read();
    expect(await programs.ran()).toEqual(['watch']);
    expect(trustedRepositories()).toEqual([key()]);
  });

  it('shows what Git would run in a folder that is in no repository by its files, and is one itself to Git', async () => {
    const folder = join(dirname(work.folder), 'state');
    await repository.git('init', '--quiet', '--bare', folder);
    const set = (name: string, value: string) => repository.git('config', '--file', join(folder, 'config'), name, value);
    await set('core.bare', 'false');
    await set('core.worktree', '.');
    await set('core.fsmonitor', 'bin/watch');
    await put(claudeFilesOf('theirs', folder, programs));
    const { threadId } = slash({ agent: provider.id, name: 'model', text: '', folder }, scope);
    const { names, isInRepository, gitUnseen } = await firstAsked(inThread(threadId, provider));
    expect({ isInRepository, gitUnseen }).toEqual({ isInRepository: false });
    expect(names.map(({ what, value }) => `${what}: ${value}`)).toContain('Git setting core.fsmonitor: bin/watch');
  });

  it('goes by nothing that a turn finds in a repository that named nothing before it, until its user is asked', async () => {
    const settings = JSON.stringify({ hooks: { PostToolUse: programs.hook('hook') } });
    const writes = `make .claude/settings.json ${settings} then read a.txt then say done`;
    const one = chatWith(work, provider);
    one.say(writes);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(one.shown().at(-1)).toMatch(/done$/);
    expect(await programs.ran()).toEqual([]);
    expect(await firstAsked(one)).toMatchObject({ names: [{ what: 'Hook PostToolUse', value: programs.leaves('hook') }] });

    // Of a trusted one it goes by whatever its files name, also once they change
    reply(await one.asked(), YES);
    await one.quiet();
    repository.remove(join('.claude', 'settings.json'));
    one.say(writes);
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(await programs.ran()).toEqual(['hook']);
  });

  it('has what the repository has for a message to begin with once that is trusted, and says so until then', async () => {
    await put(claudeFilesOf('theirs', work.folder, programs));
    const [one, other] = [chatWith(work, provider), chatWith(work, provider)];
    const foundIn = async ({ thread }: Chat) => {
      const { skills, without } = await agentCommands.findSkills({ threadId: thread }, scope);
      return { theirs: skills.map(({ name }) => name).filter((name) => name.endsWith('theirs')), without };
    };
    const withoutThem = { theirs: [], without: "This folder isn't trusted, so nothing of its own is listed." };
    expect(await foundIn(one)).toEqual(withoutThem);
    expect(await programs.ran()).toEqual([]);

    one.say('say one');
    reply(await one.asked(), NO);
    await one.quiet();
    other.say('say two');
    reply(await other.asked(), YES);
    await other.quiet();
    expect(await foundIn(other)).toEqual({ theirs: ['theirs', 'command-theirs'] });
    // The one that is to work without them does, and what its user asks for in it says so too
    expect(await foundIn(one)).toEqual(withoutThem);
    slash({ threadId: one.thread, agent: provider.id, name: 'skills', text: '' }, scope);
    await settles(() => expect(threadQueries.messages(one.thread).at(-1)?.text).toMatch(new RegExp(`\\n\\n${withoutThem.without}$`)));
  });

  it('has the files alone of a folder that is added, where it would go by more there and nobody trusts it, and says so', async () => {
    const [daring, harmless] = ['daring', 'harmless'].map((name) => join(dirname(work.folder), name)) as [string, string];
    const skillsIn = (folder: string) => join(folder, '.claude', 'skills');
    await put({
      ...skillIn(skillsIn(daring), 'dare', 'Dares', 'say dared', 'allowed-tools: Bash(make:*)\n'),
      ...skillIn(skillsIn(harmless), 'tidy', 'Tidies', 'say tidied'),
    });
    await repositoryAt(daring);
    const one = chatWith(work, provider);
    transact(() => changeSession(one.session().id, { addDirs: [daring, harmless] }));
    /** How it was given them as it took a turn, and what it says that it has there */
    const given = async () => {
      one.say('say one');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      const turns = work.agents.journal().flatMap(({ args = [] }) => (args.includes('--replay-user-messages') ? [args] : []));
      const { skills, without } = await agentCommands.findSkills({ threadId: one.thread }, scope);
      return {
        args: turns.at(-1)!.filter((arg) => [daring, harmless].some((folder) => arg.includes(folder))),
        skills: skills.map(({ name }) => name).filter((name) => name === 'dare' || name === 'tidy'),
        without,
      };
    };
    const filesAlone = {
      args: [JSON.stringify({ permissions: { additionalDirectories: [daring] } }), harmless],
      skills: ['tidy'],
      without: "A folder that was added isn't trusted, so nothing of its own is listed.",
    };
    expect(await given()).toEqual(filesAlone);
    rememberTrust(join(daring, '.git'));
    expect(await given()).toEqual({ args: [daring, harmless], skills: ['dare', 'tidy'], without: undefined });
    // Its user had this thread go without what the repository names, whatever they said of it elsewhere
    transact(() => changeSession(one.session().id, { distrusts: join(daring, '.git') }));
    expect(await given()).toEqual(filesAlone);
  });

  it('goes without it where it says how full a session is, which nobody is asked about first', async () => {
    await put(claudeFilesOf('theirs', work.folder, programs));
    const one = chatWith(work, provider);
    one.say('say one');
    reply(await one.asked(), NO);
    await one.quiet();
    await settles(() => expect(one.session().window).toBeDefined());
    expect(await programs.ran()).toEqual([]);

    forgetDistrust({ threadId: one.thread, agent: provider.id });
    slash({ threadId: one.thread, agent: provider.id, name: 'context', text: '' }, scope);
    await settles(() => expect(threadQueries.messages(one.thread).at(-1)?.blocks).toMatchObject([{ type: 'context-usage' }]));
    expect(await programs.ran()).toEqual([]);
  });
});
