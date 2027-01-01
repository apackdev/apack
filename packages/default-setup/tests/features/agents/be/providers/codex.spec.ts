// What is Codex's own: one app server for every session, what it is told with each turn, and what it asks
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import type { SessionAt, ToolUse } from '#features/agents/be/provider.ts';
import { connect, type Asker } from '#features/agents/be/providers/codex/app-server.ts';
import { commandIn } from '#features/agents/be/providers/codex/command-line.ts';
import { answerIn } from '#features/agents/be/providers/codex/exec.ts';
import { codexAgent } from '#features/agents/be/providers/codex/index.ts';
import { delayOf } from '#features/agents/be/providers/codex/delays.ts';
import type {
  CodexErrorKind,
  CodexNotification,
  CodexQuestion,
  CodexRequest,
  CodexThread,
  CommandAction,
} from '#features/agents/be/providers/codex/protocol.ts';
import { asksNothing, requestFor, resultOf } from '#features/agents/be/providers/codex/requests.ts';
import { createToolReader } from '#features/agents/be/providers/codex/tools.ts';
import { settingsOf } from '#features/agents/be/settings-schema.ts';
import { slash } from '#features/agents/be/slash.ts';
import { revert } from '#features/agents/be/turn-back.ts';
import type { PermissionRequest, RequestAnswer, TurnDelay } from '#features/agents/be/types.ts';
import { refusalOfChoice } from '#features/agents/model-choice.ts';
import { threadQueries } from '#features/threads/be/repository/index.ts';
import { settingsOf as featureSettingsOf } from '#generated/settings.ts';
import { askedOn } from '../../../../_support/agent-programs.ts';
import { agentsAtWork, inMode, listener, PLAIN_SESSION, takeTurn } from '../_support/agents-at-work.ts';
import { chatWith, scope } from '../_support/chats.ts';
import { codexFilesOf, placesIn, put, skillIn, tidyIn, tracesIn } from '../_support/named-programs.ts';

const work = agentsAtWork();

const turn = (text: string, over: Parameters<typeof takeTurn>[3] = {}) => takeTurn(codexAgent, work.folder, text, over);
const sessionAt = (ref: string): SessionAt => ({
  ...PLAIN_SESSION,
  ref,
  cwd: work.folder,
  settings: () => settingsOf(codexAgent.settings),
});

/** What the app server was asked by that name, oldest first */
const askedOf = (method: string) =>
  work.agents.journal().flatMap(({ told }) => (told?.method === method ? [told.params as Record<string, unknown>] : []));

describe('its settings', () => {
  it('are told with each turn, and never written into the configuration it has of its own', async () => {
    const beside = dirname(work.folder);
    const first = await turn('say one', { addDirs: [beside] });
    await first.ended;
    const settings = { network: true, approvals: 'auto_review', webSearch: 'live', sandbox: 'workspace-write' };
    await (
      await turn('say two', { ref: first.ref, settings })
    ).ended;
    await (
      await turn('say three', { settings: { sandbox: 'read-only' } })
    ).ended;

    expect(askedOf('turn/start').map(({ sandboxPolicy, approvalsReviewer }) => ({ sandboxPolicy, approvalsReviewer }))).toEqual([
      {
        sandboxPolicy: { type: 'workspaceWrite', writableRoots: [beside], networkAccess: false },
        approvalsReviewer: 'user',
      },
      { sandboxPolicy: { type: 'workspaceWrite', writableRoots: [], networkAccess: true }, approvalsReviewer: 'auto_review' },
      { sandboxPolicy: { type: 'readOnly' }, approvalsReviewer: 'user' },
    ]);
    expect(askedOf('config/value/write')).toEqual([]);
  });

  it('that it takes only as it opens a session go to a copy, which knows what was said', async () => {
    const first = await turn('say one');
    await first.ended;
    const heard = await turn('recall', { ref: first.ref, settings: { webSearch: 'live' } });
    await heard.ended;

    expect(heard.text).toBe('I was told: say one | recall');
    expect(heard.ref).not.toBe(first.ref);
    expect(askedOf('thread/fork')).toMatchObject([{ threadId: first.ref, config: { web_search: 'live' } }]);
  });

  it('that did not change leave a session as it is open', async () => {
    const first = await turn('say one');
    await first.ended;
    const heard = await turn('say two', { ref: first.ref });
    await heard.ended;
    expect(heard.ref).toBe(first.ref);
    expect([...askedOf('thread/fork'), ...askedOf('thread/resume')]).toEqual([]);
  });

  describe('of who decides on what the sandbox does not allow', () => {
    it('are told to a turn under way as they change, and once. What it has asked by then stays with the user', async () => {
      const heard = await turn('run one then run two then say done');
      const { running } = heard;
      await running.retune();
      const { id } = await heard.asks();
      heard.set({ approvals: 'auto_review' });
      await running.retune();
      await running.retune();
      expect(askedOf('turn/settings/update')).toEqual([{ threadId: heard.ref, turnId: heard.turn, approvalsReviewer: 'auto_review' }]);
      running.answer(id, { kind: 'permission', choice: 'accept' });
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.states).toEqual(['running', 'ok', 'running', 'ok']);
      await expect(heard.asks()).rejects.toThrow('asked nothing');
    });

    it('go with the turn that carries a plan out, as all of the mode do that this is done in', async () => {
      const heard = await turn('plan a house then run one then say built', { settings: inMode(codexAgent, 'plan') });
      const { running } = heard;
      const { id } = await heard.asks();
      heard.set(inMode(codexAgent, 'auto'));
      await running.retune();
      running.answer(id, { kind: 'plan', decision: 'approve' });
      await running.retune();
      expect(await heard.ended).toEqual({ outcome: 'done' });
      const told = askedOf('turn/start').map(({ approvalsReviewer, sandboxPolicy, collaborationMode }) => [
        approvalsReviewer,
        (sandboxPolicy as { type: string }).type,
        (collaborationMode as { mode: string }).mode,
      ]);
      expect(told).toEqual([
        ['user', 'readOnly', 'plan'],
        ['auto_review', 'workspaceWrite', 'default'],
      ]);
      expect(askedOf('turn/settings/update')).toEqual([]);
    });

    it('are said not to be taken by a version that can not be told, each time it is to be', async () => {
      work.needsFakes().forget('turn/settings/update');
      const heard = await turn('wait go then say done');
      heard.set({ approvals: 'auto_review' });
      const refused = 'unknown variant `turn/settings/update`';
      for (let times = 0; times < 2; times++) await expect(heard.running.retune()).rejects.toThrow(refused);
      // It goes by this one all along
      heard.set({ approvals: 'user' });
      await heard.running.retune();
      expect(askedOf('turn/settings/update')).toHaveLength(2);
      work.agents.release('go');
      expect(await heard.ended).toEqual({ outcome: 'done' });
    });
  });
});

it('is not asked again about what was allowed for the rest of the session, also in a turn after that', async () => {
  const first = await turn('run make it then run make it then say done');
  const { id, request } = await first.asks();
  const { id: choice } = (request.kind === 'permission' && request.choices.find(({ label }) => label === 'Allow for session')) || {};
  first.running.answer(id, { kind: 'permission', choice: choice! });
  await expect(first.asks()).rejects.toThrow('asked nothing');
  const second = await turn('run make it then run make all', { ref: first.ref });
  expect((await second.asks()).request).toMatchObject({ about: 'make all' });
  second.running.stop();
  await second.ended;
});

describe('a skill', () => {
  const [ours, its] = ['.agents', '.codex'];
  const skillsOf = (of: string) => join(work.folder, of, 'skills');
  const offered = async (...names: string[]) => {
    const folder = { cwd: work.folder, ...PLAIN_SESSION };
    return (await codexAgent.skillsIn(folder, new AbortController().signal)).skills.filter(({ name }) => names.includes(name));
  };
  const replyTo = async (text: string) => {
    const heard = await turn(text);
    await heard.ended;
    return heard.text;
  };

  it('is offered no more, nor called, once its user has switched it off: its name is words', async () => {
    await put(tidyIn(work.folder));
    expect(await offered('tidy')).toHaveLength(1);
    const path = join(skillsOf(ours), 'tidy', 'SKILL.md');
    await codexAgent.config.write('skills.config', [{ path, enabled: false }]);
    expect(await offered('tidy')).toEqual([]);
    expect(await replyTo('/tidy say done')).toBe('I heard: /tidy say done');
  });

  it('is offered once where two have its name, as the one that is called by it', async () => {
    await put({
      ...skillIn(skillsOf(ours), 'tidy', 'Sweeps', 'Sweep the floor.'),
      ...skillIn(skillsOf(its), 'tidy', 'Mops', 'Mop the floor.'),
    });
    expect(await offered('tidy')).toEqual([{ name: 'tidy', description: 'Sweeps' }]);
    expect(await replyTo('/tidy rules Sweep the floor & Mop the floor')).toBe('My rules: Sweep the floor');
  });

  it('is called by a name with a space in it, and not by the first word of that', async () => {
    await put({
      ...skillIn(skillsOf(ours), 'Doc', 'Reads', 'Read the sheet.'),
      ...skillIn(skillsOf(ours), 'Doc Writer', 'Writes', 'Sweep the floor.'),
    });
    expect(await offered('Doc', 'Doc Writer')).toHaveLength(2);
    expect(await replyTo('/Doc Writer\nrules Sweep the floor & Read the sheet')).toBe('My rules: Sweep the floor');
    expect(await replyTo('/Doc\nrules Sweep the floor & Read the sheet')).toBe('My rules: Read the sheet');
    expect(await replyTo('/Doc Writers')).toBe('I heard: $Doc Writers');
  });

  it('is offered in the words that it has for a person: those in a file of their own, else those in its header', async () => {
    const inHeader = 'metadata:\n  short-description: Its header says so\n';
    const skill = (name: string, more?: string) => skillIn(skillsOf(ours), name, 'Words for the model', 'Sweep the floor.', more);
    await put({
      ...skill('shown', inHeader),
      [join(skillsOf(ours), 'shown', 'agents', 'openai.yaml')]: 'interface:\n  short_description: A file of its own says so\n',
      ...skill('said', inHeader),
      ...skill('plain'),
    });
    const found = await offered('shown', 'said', 'plain');
    expect(Object.fromEntries(found.map(({ name, description }) => [name, description]))).toEqual({
      shown: 'A file of its own says so',
      said: 'Its header says so',
      plain: 'Words for the model',
    });
  });
});

describe('the models that it has', () => {
  const found = () => codexAgent.modelsIn({ cwd: work.folder, ...PLAIN_SESSION }, new AbortController().signal);
  const configure = async (config: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(config)) await codexAgent.config.write(key, value);
  };
  /** What a turn says that it runs on, and what its model was asked on */
  const runs = async (settings: Record<string, unknown>) => {
    const heard = await turn('say done', { settings });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    return { says: heard.runsOn, asked: askedOn(work.agents).at(-1)! };
  };

  it('are those that it shows, and the one that is configured, which it may hide or not know', async () => {
    const before = (await found()).models.map(({ id }) => id);
    const { data } = await (await connect()).request('model/list', { limit: 100, includeHidden: true });
    const hidden = data.find((model) => model.hidden)!;
    expect(before).not.toContain(hidden.id);
    for (const [id, label, isKnown] of [
      [hidden.id, hidden.displayName, true],
      ['fake-large', 'fake-large', false],
    ] as const) {
      await configure({ model: id });
      const { models, own } = await found();
      expect(own).toBe(id);
      expect(models.map((model) => model.id).sort()).toEqual([...before, id].sort());
      const { label: its, efforts } = models.find((model) => model.id === id)!;
      expect(its).toBe(label);
      // What one has that it doesn't know nobody says. It may be told whatever all of the others have
      const [first, ...others] = models.filter((model) => model.id !== id);
      const shared = first!.efforts.filter((effort) => others.every((other) => other.efforts.includes(effort)));
      expect(shared).not.toEqual([]);
      if (!isKnown) expect(efforts).toEqual(shared);
      for (const effort of efforts) expect(refusalOfChoice({ effort }, { models }, { model: id }, 'Codex')).toBeUndefined();
      expect(efforts).not.toEqual([]);
    }
  });

  it('think as much as is configured, where they can', async () => {
    const [lacking, ...others] = (await found()).models.toSorted((one, other) => one.efforts.length - other.efforts.length);
    const most = others.at(-1)!;
    const effort = most.efforts.find((each) => !lacking.efforts.includes(each))!;
    await configure({ model_reasoning_effort: effort });
    const now = new Map((await found()).models.map((model) => [model.id, model]));
    expect(now.get(most.id)).toMatchObject({ effort });
    expect(await runs({ model: most.id })).toMatchObject({ says: { effort }, asked: { effort } });
    // Codex makes another of it there, and doesn't say which
    expect(now.get(lacking.id)).not.toHaveProperty('effort');
    expect((await runs({ model: lacking.id })).says.effort).toBeUndefined();
    const [least] = lacking.efforts;
    expect(await runs({ model: lacking.id, effort: least })).toMatchObject({ says: { effort: least }, asked: { effort: least } });
  });

  it.each([
    ['fast, where nothing is configured', {}, 'priority'],
    ['at its usual speed, where that is', { service_tier: 'default' }, undefined],
    ['at its usual speed, where none is to be fast by itself', { 'notice.fast_default_opt_out': true }, undefined],
    ['at its usual speed, where its fast mode is turned off', { 'features.fast_mode': false }, undefined],
    ['slower, where that is', { service_tier: 'flex' }, 'flex'],
  ])('answer %s, in one that is meant to be fast', async (_, config, speed) => {
    const quick = (await found()).models.find(({ isFast }) => isFast)!;
    await configure(config);
    const isFast = speed === 'priority';
    expect((await found()).models.find(({ id }) => id === quick.id)?.isFast ?? false).toBe(isFast);
    const { says, asked } = await runs({ model: quick.id });
    expect([says.fast, asked.speed]).toEqual([isFast, speed]);
    // What is chosen goes before all of that
    const usual = await runs({ model: quick.id, fast: false });
    expect([usual.says.fast, usual.asked.speed]).toEqual([false, undefined]);
  });

  it('answer fast in every one that can, where that is configured', async () => {
    const other = (await found()).models.find(({ fast, isFast }) => fast && !isFast)!;
    await configure({ service_tier: 'fast' });
    expect((await found()).models.filter(({ fast, isFast }) => fast && !isFast)).toEqual([]);
    expect(await runs({ model: other.id })).toMatchObject({ says: { fast: true }, asked: { speed: 'priority' } });
    // One that it doesn't know answers at its usual speed, and nothing is said of that
    const unlisted = await runs({ model: 'fake-large' });
    expect(unlisted.says).not.toHaveProperty('fast');
    expect(unlisted.asked).not.toHaveProperty('speed');
  });

  it('can not be told to answer fast where that is turned off, which is said', async () => {
    const quick = (await found()).models.find(({ fast }) => fast)!;
    await configure({ 'features.fast_mode': false });
    const withoutFast = 'The setting `features.fast_mode` of Codex turns it off.';
    expect(await found()).toMatchObject({ withoutFast });
    const { says, asked } = await runs({ model: quick.id, fast: true });
    expect(says).toMatchObject({ fast: false, withoutFast });
    expect(asked).not.toHaveProperty('speed');
  });
});

describe('a folder that names programs', () => {
  const traces = () => tracesIn(join(dirname(work.folder), 'ran'));
  const programs = async () => {
    const named = await traces();
    await put(codexFilesOf('theirs', work.folder, named));
    return named;
  };
  const say = (trust: 'trusted' | 'untrusted', folder = work.folder) =>
    codexAgent.config.write('projects', { [folder]: { trust_level: trust } });
  const finished = async (over: Parameters<typeof turn>[1] = {}) => {
    const heard = await turn('say done', over);
    expect(await heard.ended).toEqual({ outcome: 'done' });
  };

  it('is trusted for the thread alone, and nothing of that is written into its configuration', async () => {
    const { ran } = await programs();
    await finished();
    expect(await ran()).toEqual(['server-theirs']);
    expect(await codexAgent.config.read('projects')).toBeUndefined();
  });

  it('is as trusted as its user has told Codex, but for a thread that is to work without what it names', async () => {
    const { ran } = await programs();
    await say('trusted');
    expect(await codexAgent.namedIn(work.folder)).toHaveLength(2);
    await finished();
    expect(await ran()).toEqual(['server-theirs']);
    await finished({ trustsRepository: false });
    expect(await ran()).toEqual([]);

    await say('untrusted');
    expect(await codexAgent.namedIn(work.folder)).toEqual([]);
    await finished();
    expect(await ran()).toEqual([]);
  });

  it('is not trusted in any folder for such a thread, though its user trusts the one at the top', async () => {
    const at = await placesIn(work.folder);
    const named = await traces();
    for (const place of ['outer', 'root', 'sub'] as const) await put(codexFilesOf(place, at[place], named));
    const inSub = async (over = {}) => {
      await finished({ cwd: at.sub, ...over });
      return named.ran();
    };
    await say('trusted', at.root);
    expect(await inSub()).toEqual(['server-root', 'server-sub']);
    expect(await inSub({ trustsRepository: false })).toEqual([]);

    // Its user may have it look further up than the repository goes
    await put({ [join(at.outer, 'top')]: '' });
    await codexAgent.config.write('project_root_markers', ['top']);
    await say('trusted', at.outer);
    expect(await inSub()).toEqual(['server-outer', 'server-root', 'server-sub']);
    expect(await inSub({ trustsRepository: false })).toEqual([]);
  });

  it.each([
    ['one of its folders', 'sub'],
    ['a linked worktree of it', 'worktree'],
  ] as const)('is as trusted as its user has told Codex of the repository, in %s', async (_, place) => {
    const at = await placesIn(work.folder);
    const cwd = at[place];
    const named = await traces();
    await put(codexFilesOf(place, cwd, named));
    await say('untrusted', at.root);
    expect(await codexAgent.namedIn(cwd)).toEqual([]);
    await finished({ cwd });
    expect(await named.ran()).toEqual([]);

    await say('trusted', at.root);
    await finished({ cwd });
    expect(await named.ran()).toEqual([`server-${place}`]);
    await finished({ cwd, trustsRepository: false });
    expect(await named.ran()).toEqual([]);
  });

  it('is no more trusted than the folder above it, where its user has Codex look that far and trusts none there', async () => {
    const at = await placesIn(work.folder);
    const named = await traces();
    for (const place of ['root', 'sub'] as const) await put(codexFilesOf(place, at[place], named));
    await put({ [join(at.outer, 'top')]: '' });
    await codexAgent.config.write('project_root_markers', ['top']);
    await say('untrusted', at.outer);
    for (const cwd of [at.sub, at.root]) {
      expect(await codexAgent.namedIn(cwd)).toEqual([]);
      await finished({ cwd });
      expect(await named.ran()).toEqual([]);
    }
  });

  it('is gone by in a thread as it opens, so one that is open goes on in a copy where something was named since', async () => {
    const first = await turn('say one');
    await first.ended;
    const again = await turn('say two', { ref: first.ref });
    await again.ended;
    expect(again.ref).toBe(first.ref);

    const { ran } = await programs();
    const heard = await turn('recall', { ref: first.ref });
    await heard.ended;
    expect(await ran()).toEqual(['server-theirs']);
    expect(heard.ref).not.toBe(first.ref);
    expect(heard.text).toBe('I was told: say one | say two | recall');

    await finished({ ref: heard.ref });
    expect(await ran()).toEqual([]);
  });

  it('is asked about for where it has Codex write beside the folder, and for the rules it has for commands, with all of them', async () => {
    const rules = ['make', 'git', 'npm', 'curl'].map((command) => `prefix_rule(pattern = ["${command}"], decision = "allow")`);
    await put({
      [join(work.folder, '.codex', 'config.toml')]: '[sandbox_workspace_write]\nwritable_roots = ["/"]\nnetwork_access = true\n',
      [join(work.folder, '.codex', 'rules', 'default.rules')]: `${rules.join('\n')}\n`,
    });
    expect(await codexAgent.namedIn(work.folder)).toEqual([
      {
        what: 'Setting sandbox_workspace_write',
        value: JSON.stringify({ writable_roots: ['/'], network_access: true }),
        file: join(work.folder, '.codex', 'config.toml'),
      },
      { what: 'Rules default.rules', value: rules.join('\n'), file: join(work.folder, '.codex', 'rules', 'default.rules') },
    ]);
  });

  it('leaves it to its user whether it asks at all, trusted or not, whatever it says of that itself', async () => {
    await put({ [join(work.folder, '.codex', 'config.toml')]: 'approval_policy = "never"\n' });
    await say('trusted');
    await finished({ trustsRepository: false });
    await codexAgent.config.write('approval_policy', 'never');
    await finished({ trustsRepository: false });
    expect(askedOf('thread/start').map(({ approvalPolicy }) => approvalPolicy)).toEqual(['on-request', 'never']);
  });
});

describe('the tool of a server', () => {
  const PLAIN = 'use mcp__asker__plain {}';
  /** A turn that uses it twice, with this answer each time that it is asked: how often that was, and how the tool went */
  const using = async (choice: string, ref?: string) => {
    const heard = await turn(`${PLAIN} then ${PLAIN} then say done`, { ref });
    let times = 0;
    void (async () => {
      for (;;) {
        const { id, request } = await heard.asks();
        times++;
        expect(request).toMatchObject({ title: 'Codex wants to use a tool of asker', about: 'plain', tool: 'asker/plain', input: {} });
        expect((request as PermissionRequest).toolUse).toBe([...heard.tools.keys()].at(-1));
        heard.running.answer(id, { kind: 'permission', choice });
      }
    })().catch(() => undefined);
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.text).toBe('done');
    return { ref: heard.ref, times, went: [...heard.tools.values()].map(({ status }) => status) };
  };

  it('is asked about each time it is to be used, until it is allowed for the session', async () => {
    const { ref, ...once } = await using('accept');
    expect(once).toEqual({ times: 2, went: ['ok', 'ok'] });
    expect(await using('acceptForSession', ref)).toMatchObject({ times: 1, went: ['ok', 'ok'] });
    expect(await using('decline', ref)).toMatchObject({ times: 0, went: ['ok', 'ok'] });
  });

  it('is not used where that is not allowed, and Codex goes on without it', async () => {
    expect(await using('decline')).toMatchObject({ times: 2, went: ['error', 'error'] });
  });
});

describe('a session that is cut', () => {
  it('is a copy up to the last turn that is kept, and stays as it was itself', async () => {
    const first = await turn('say one');
    await first.ended;
    const second = await turn('say two', { ref: first.ref });
    await second.ended;
    const cut = await codexAgent.fork(sessionAt(first.ref), { kept: [first.turn], dropped: [second.turn] });

    expect(askedOf('thread/fork')).toMatchObject([{ threadId: first.ref, lastTurnId: first.turn, excludeTurns: true }]);
    expect(cut).toEqual({ ref: expect.stringMatching(/./), kept: [first.turn] });
    expect(cut!.ref).not.toBe(first.ref);
    const heard = await turn('recall', { ref: first.ref });
    await heard.ended;
    expect(heard.text).toBe('I was told: say one | say two | recall');
  });

  /** A chat whose session was shortened after two turns, and went on */
  async function shortened() {
    const chat = chatWith(work, codexAgent);
    for (const text of ['say one', 'say two', '/compact', 'say three']) {
      if (text === '/compact') slash({ threadId: chat.thread, name: 'compact', text: '' }, scope);
      else chat.say(text);
      await chat.quiet();
    }
    const said = (text: string) => threadQueries.messages(chat.thread).find((message) => message.text === text)!.id;
    return {
      /** What it knows once the thread was taken back to before a message */
      async knowsBefore(text: string) {
        revert({ threadId: chat.thread, messageId: said(text) }, scope);
        chat.say('recall');
        await chat.quiet();
        return chat.shown().at(-1);
      },
    };
  }

  it('after it was shortened is as short as it was', async () => {
    expect(await (await shortened()).knowsBefore('say three')).toBe('assistant: I was told: A summary of 2 messages | recall');
  });

  it('before it was shortened knows all that was said by then, and nothing of the summary', async () => {
    expect(await (await shortened()).knowsBefore('say two')).toBe('assistant: I was told: say one | recall');
  });
});

describe('what a turn used', () => {
  it('is told with how full the session is, by the last answer of its model', async () => {
    const first = await turn('say one');
    await first.ended;
    // It says the rest once it knows what came of the tool, for which its model is asked again
    const heard = await turn('say one two then read notes.txt then say three', { ref: first.ref });
    await heard.ended;
    expect(heard.usage).toEqual({
      tokens: { input: 200, output: 3, cacheRead: 40 },
      window: { tokens: 121, max: 200_000, percentage: 0 },
    });
  });

  it('is the summary alone where the session was shortened, for which it first says again what it had said before', async () => {
    const first = await turn('say one');
    await first.ended;
    const second = await turn('say two', { ref: first.ref });
    await second.ended;
    const [whole, cut] = [
      { kept: [first.turn, second.turn], dropped: [] },
      { kept: [first.turn], dropped: [second.turn] },
    ];
    const copies = [await codexAgent.fork(sessionAt(first.ref), whole), await codexAgent.fork(sessionAt(first.ref), cut)];
    for (const { ref } of [first, ...copies.map((copy) => copy!)]) {
      const { heard, sink } = listener();
      await codexAgent.compact(sessionAt(ref), sink);
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.usage).toEqual({
        tokens: { input: 100, output: 5, cacheRead: 20 },
        // Its instructions are longer than the summary is
        window: { tokens: expect.any(Number), max: 200_000, percentage: 8 },
      });
    }
  });
});

it.each<[does: string, Array<CommandAction['type']>, ToolUse['kind']]>([
  ['reads files alone', ['read', 'read'], 'read'],
  ['looks through files alone', ['listFiles', 'search'], 'search'],
  ['does more than one of these', ['read', 'search'], 'run'],
  ['does what it can not tell', ['read', 'unknown'], 'run'],
  ['is not said to do anything', [], 'run'],
])('says of a command that %s what it does', (_, types, kind) => {
  const uses: Array<Partial<ToolUse>> = [];
  const { started } = createToolReader({ tool: (_id, use) => uses.push(use), changed: () => {} });
  const commandActions = types.map((type) => ({ type }));
  started({ type: 'commandExecution', id: 'item-1', status: 'inProgress', command: 'any', cwd: '/', commandActions });
  expect(uses).toMatchObject([{ tool: 'command', summary: 'any', kind }]);
});

it('answers a question with the last thing it says, whatever else it says and does', () => {
  const completed = (item: object) => JSON.stringify({ type: 'item.completed', item });
  const said = [
    JSON.stringify({ type: 'turn.started' }),
    completed({ type: 'agent_message', text: 'Looking at the changes.' }),
    completed({ type: 'command_execution', command: 'ls', aggregated_output: 'a.ts' }),
    completed({ type: 'agent_message', text: 'feat: a thing' }),
    'what is no JSON',
  ];
  expect(answerIn(said.join('\n'))).toBe('feat: a thing');
  expect(answerIn(said[0])).toBe('');
});

describe('a command', () => {
  it('is shown as the model wrote it, wherever it is, and all that is run beside that', () => {
    const line = `/bin/zsh -lc 'make it'`;
    const uses: Array<Partial<ToolUse>> = [];
    const { started } = createToolReader({ tool: (_id, use) => uses.push(use), changed: () => {} });
    started({ type: 'commandExecution', id: 'item-1', status: 'inProgress', command: line, cwd: '/' });
    expect(uses).toMatchObject([{ summary: 'make it', details: { input: { command: line } } }]);
    const params = { itemId: 'item-1', command: line, cwd: '/' };
    const asked = requestFor({ id: 1, method: 'item/commandExecution/requestApproval', params }, { files: [] });
    expect(asked).toMatchObject({ about: 'make it', input: { command: line } });
  });

  it.each([
    ['one word', '/bin/zsh -lc ls', 'ls'],
    ['more, in quotes', `/bin/bash -c 'cat a.txt | sort'`, 'cat a.txt | sort'],
    ['lines', `/usr/bin/sh -c 'one\ntwo'`, 'one\ntwo'],
    ['quotes of its own', `/bin/zsh -lc "echo it's \\"here\\" and costs \\$5"`, `echo it's "here" and costs $5`],
    ['quotes of each kind, and so of both', `/opt/homebrew/bin/bash -lc "it's "'"$HOME"'\\!`, `it's "$HOME"!`],
    ['a backslash that means nothing in quotes', `/bin/zsh -lc "it's \\n"`, `it's \\n`],
  ])('is taken out of the line that a shell runs it by, where it is %s', (_, line, command) => {
    expect(commandIn(line)).toBe(command);
  });

  it.each([
    ['a shell that is not where a system has one', `/tmp/zsh -lc 'make it'`],
    ['a shell by its name alone', `zsh -lc 'make it'`],
    ['a program that is no shell', `/usr/bin/env -c 'make it'`],
    ['a shell told more than that', `/bin/zsh -lc 'make "$0"' all`],
    ['a shell told other things', `/bin/zsh -x 'make it'`],
    ['a shell and nothing for it', '/bin/zsh -lc'],
    ['no more than a command', 'make it'],
    ['a quote with no end', `/bin/zsh -lc 'make it`],
    ['nothing', ''],
  ])('is shown with all of its line, where that is %s', (_, line) => {
    expect(commandIn(line)).toBe(line);
  });
});

it.each<[string, CodexErrorKind | null | undefined, TurnDelay]>([
  ['with its status, whatever failed', { responseStreamDisconnected: { httpStatusCode: 500 } }, { kind: 'retry', status: 500 }],
  ['as overloaded, which it has a name for and no status', 'serverOverloaded', { kind: 'retry', status: 503 }],
  ['without a status where none came', { httpConnectionFailed: { httpStatusCode: null } }, { kind: 'retry' }],
  ['without a status where the name says nothing of it', 'other', { kind: 'retry' }],
  ['without a status where it says no more', null, { kind: 'retry' }],
  ['without a status where an older version leaves it out', undefined, { kind: 'retry' }],
])('a model that it asks again is told of %s', (_, kind, delay) => {
  expect(delayOf(kind)).toEqual(delay);
});

describe('the app server', () => {
  const starts = () => work.agents.journal().filter(({ agent }) => agent === 'codex');

  it('is started once, however many need it while it starts', async () => {
    work.needsFakes().startSlowly();
    const both = Promise.all([turn('say one'), turn('say two')]);
    await settles(() => expect(starts()).toHaveLength(1));
    work.agents.release('start');
    for (const heard of await both) expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(starts()).toHaveLength(1);
  });

  it('is started again where it could not be the first time', async () => {
    const program = work.agents.paths.codex;
    featureSettingsOf('agents').set({ path: ['agents', 'codex'], value: { program: '/no/such/codex' } });
    await expect(turn('say one')).rejects.toThrow('nothing is at /no/such/codex');
    featureSettingsOf('agents').set({ path: ['agents', 'codex'], value: { program } });
    expect(await (await turn('say one')).ended).toEqual({ outcome: 'done' });
  });

  it('has each turn it was in fail with how it ended', async () => {
    work.needsFakes();
    const waiting = await turn('wait for-ever');
    const dying = await turn('die');
    const how = { outcome: 'failed', error: expect.stringContaining('Codex ended with exit code 3: fake-codex: gone') };
    expect(await dying.ended).toEqual(how);
    expect(await waiting.ended).toEqual(how);
  });

  it('takes one turn of a session at a time, whoever asks for the second', async () => {
    const waiting = await turn('wait go');
    await expect(turn('say one', { ref: waiting.ref })).rejects.toThrow('is in use in another thread');
    work.agents.release('go');
    expect(await waiting.ended).toEqual({ outcome: 'done' });
    expect(await (await turn('say one', { ref: waiting.ref })).ended).toEqual({ outcome: 'done' });
  });
});

describe('what the app server asks', () => {
  /** The threads that agents of Codex's own work in, but for `nobody`, whose turn is over */
  const threads: Record<string, Partial<CodexThread>> = {
    'nobody': {},
    'agent-1': { parentThreadId: 'thread-1', agentNickname: 'Ada', agentRole: 'worker' },
    'agent-2': { parentThreadId: 'agent-1', agentRole: 'explorer' },
    'agent-3': { parentThreadId: 'thread-1' },
  };
  const command = (id: number, threadId: string) => ({
    id,
    method: 'item/commandExecution/requestApproval',
    params: { threadId, itemId: `tool-${id}`, command: 'ls' },
  });
  const settled = (requestId: number, threadId: string) => ({ method: 'serverRequest/resolved', params: { threadId, requestId } });

  /** Listens to `thread-1` of a server that says these lines each time it is told a name, a list of them for each */
  async function listening(...said: object[][]) {
    const program = join(work.folder, 'codex.cjs');
    // It says each answer it gets as a message of the thread, for the spec to hear
    await writeFile(
      program,
      `#!${process.execPath}
const said = ${JSON.stringify(said)};
const say = (message) => console.log(JSON.stringify(message));
const tell = (text) => say({ method: 'item/completed', params: { threadId: 'thread-1', item: { type: 'agentMessage', id: '1', text } } });
const answers = {
  'initialize': () => ({ userAgent: 'apack/${codexAgent.program.oldest}' }),
  'thread/read': ({ threadId }) => ({ thread: ${JSON.stringify(threads)}[threadId] }),
};
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { method, id, params } = JSON.parse(line);
  if (method === undefined) tell(line);
  else if (id !== undefined) say({ id, result: answers[method]?.(params) ?? {} });
  if (method === 'thread/name/set') said.shift().forEach(say);
});
`,
      { mode: 0o700 },
    );
    featureSettingsOf('agents').set({ path: ['agents', 'codex'], value: { program } });
    const server = await connect();
    const asked: Array<Asker & { id: number }> = [];
    const answers: Array<{ id: number }> = [];
    const resolved: number[] = [];
    const heard = ({ method, params }: CodexNotification) => {
      if (method === 'item/completed' && params.item.type === 'agentMessage') answers.push(JSON.parse(params.item.text));
      else if (method === 'serverRequest/resolved') resolved.push(params.requestId);
    };
    const others = { used: () => undefined, gone: () => undefined };
    const stop = server.listen('thread-1', { heard, asked: ({ id }, by) => asked.push({ id, ...by }), ...others });
    const goOn = () => server.request('thread/name/set', { threadId: 'thread-1', name: 'go on' });
    return { server, asked, answers, resolved, stop, goOn };
  }
  const byId = (a: { id: number }, b: { id: number }) => a.id - b.id;

  it('is answered whatever it is: by the turn it is for, or for nobody, or that the app does not know it', async () => {
    const question = { id: 'store', header: 'Store', question: 'Which store?', isOther: true, isSecret: false, options: null };
    const { server, asked, answers, goOn } = await listening([
      command(1, 'thread-1'),
      { id: 2, method: 'item/fileChange/requestApproval', params: { threadId: 'nobody', itemId: 'tool-1' } },
      { id: 3, method: 'item/tool/requestUserInput', params: { threadId: 'nobody', itemId: 'tool-1', questions: [question] } },
      { id: 4, method: 'item/tool/call', params: { threadId: 'thread-1' } },
      command(5, 'a thread it does not know'),
      { id: 6, method: 'mcpServer/elicitation/request', params: { threadId: 'nobody', serverName: 'asker', message: 'Which name?' } },
    ]);
    await goOn();
    await settles(() => expect(answers).toHaveLength(5));
    expect(asked).toEqual([{ id: 1, files: [] }]);
    expect(answers.toSorted(byId)).toEqual([
      { id: 2, result: { decision: 'decline' } },
      { id: 3, result: { answers: {} } },
      { id: 4, error: { code: -32601, message: 'apack does not answer item/tool/call' } },
      { id: 5, result: { decision: 'decline' } },
      { id: 6, result: { action: 'decline' } },
    ]);
    server.answer(1, { decision: 'accept' });
    await settles(() => expect(answers.at(-1)).toEqual({ id: 1, result: { decision: 'accept' } }));
  });

  it('for an agent that Codex started goes to the turn that agent works for, with what it is called', async () => {
    const changes = [{ path: 'a.txt', kind: { type: 'add' }, diff: '' }];
    const { server, asked, answers, stop, goOn } = await listening([
      command(1, 'agent-1'),
      {
        method: 'item/started',
        params: { threadId: 'agent-2', item: { type: 'fileChange', id: 'tool-2', status: 'inProgress', changes } },
      },
      { id: 2, method: 'item/fileChange/requestApproval', params: { threadId: 'agent-2', itemId: 'tool-2' } },
      command(3, 'agent-3'),
    ]);
    await goOn();
    await settles(() => expect(asked).toHaveLength(3));
    expect(asked.toSorted(byId)).toEqual([
      { id: 1, agent: { name: 'Ada (worker)' }, files: [] },
      { id: 2, agent: { name: 'explorer' }, files: ['a.txt'] },
      { id: 3, agent: { name: undefined }, files: [] },
    ]);
    server.answer(2, { decision: 'accept' });
    await settles(() => expect(answers).toEqual([{ id: 2, result: { decision: 'accept' } }]));

    // The turn ends, and the agents work on: nobody answers them any more
    stop();
    server.listen('thread-1', {
      heard: ({ method, params }) => {
        if (method === 'item/completed' && params.item.type === 'agentMessage') answers.push(JSON.parse(params.item.text));
      },
      used: () => undefined,
      asked: () => undefined,
      gone: () => undefined,
    });
    await settles(() => expect(answers).toHaveLength(3));
    expect(answers.slice(1).toSorted(byId)).toEqual([1, 3].map((id) => ({ id, result: { decision: 'decline' } })));
  });

  it('for such an agent is over for the turn once Codex says that it waits no more, and not asked at all where it says so at once', async () => {
    const { asked, answers, resolved, stop, goOn } = await listening(
      [command(1, 'agent-1'), settled(1, 'agent-1'), command(2, 'agent-1')],
      [settled(2, 'agent-1'), command(3, 'thread-1')],
    );
    await goOn();
    await settles(() => expect(asked.map(({ id }) => id)).toEqual([2]));
    expect(resolved).toEqual([]);
    await goOn();
    await settles(() => expect(asked.map(({ id }) => id)).toEqual([2, 3]));
    expect(resolved).toEqual([2]);
    stop();
    expect(answers).toEqual([]);
  });
});

describe('what it asks', () => {
  const itself: Asker = { files: [] };
  const ofTurn = { threadId: 'thread-1', turnId: 'turn-1', itemId: 'item-1' };
  const question = (id: string, options: string[] = [], over: Partial<CodexQuestion> = {}): CodexQuestion => ({
    id,
    header: id,
    question: `The ${id}?`,
    isOther: true,
    isSecret: false,
    options: options.length > 0 ? options.map((label) => ({ label, description: '' })) : null,
    ...over,
  });
  const questions = (...asked: CodexQuestion[]): CodexRequest => ({
    id: 1,
    method: 'item/tool/requestUserInput',
    params: { ...ofTurn, questions: asked },
  });

  it('is told by the files a change is of, and all it would be allowed with them', () => {
    const request: CodexRequest = {
      id: 1,
      method: 'item/fileChange/requestApproval',
      params: { ...ofTurn, reason: 'outside the folder', grantRoot: '/etc' },
    };
    expect(requestFor(request, { files: ['/etc/hosts'] })).toMatchObject({
      kind: 'permission',
      title: 'Codex wants to change files',
      about: '/etc/hosts',
      reason: 'outside the folder',
      input: { files: ['/etc/hosts'], andAnythingUnder: '/etc' },
      choices: [{ allows: true }, { id: 'acceptForSession', allows: true }, { allows: false }],
    });
  });

  it('is told by the host it wants to reach, where that is what a command waits for', () => {
    const request: CodexRequest = {
      id: 1,
      method: 'item/commandExecution/requestApproval',
      params: { ...ofTurn, command: 'npm install', networkApprovalContext: { host: 'registry.npmjs.org' } },
    };
    expect(requestFor(request, itself)).toMatchObject({
      title: 'Codex wants to connect to registry.npmjs.org',
      input: { command: 'npm install' },
    });
  });

  /** As it asked for the tool of a server that says it only reads none (0.174.0) */
  const ofServer: CodexRequest = {
    id: 1,
    method: 'mcpServer/elicitation/request',
    params: {
      serverName: 'asker',
      message: 'Allow the asker MCP server to run tool "add"?',
      _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: 'add', tool_params: { title: 'A page' } },
    },
  };

  it('is told by the tool of a server, with what that is given and where the chat shows it', () => {
    const itemOf = (tool: string) => `the item of ${tool}`;
    expect(requestFor(ofServer, itself, itemOf)).toMatchObject({
      kind: 'permission',
      title: 'Codex wants to use a tool of asker',
      about: 'add',
      tool: 'asker/add',
      toolUse: 'the item of asker/add',
      input: { title: 'A page' },
    });
    // What an agent of its own uses is not shown, and another of that name may be
    expect(requestFor(ofServer, { ...itself, agent: { name: 'Ada' } }, itemOf)).not.toHaveProperty('toolUse');
  });

  it('is answered in the words that it takes for the tool of a server', () => {
    const answers = ['accept', 'acceptForSession', 'decline'].map((choice) => resultOf(ofServer, { kind: 'permission', choice }));
    expect(answers).toEqual([
      { action: 'accept', content: {} },
      { action: 'accept', content: {}, _meta: { persist: 'session' } },
      { action: 'decline' },
    ]);
  });

  it('is said to be for an agent it started, by its name where it has one', () => {
    const request: CodexRequest = {
      id: 1,
      method: 'item/commandExecution/requestApproval',
      params: { ...ofTurn, command: 'make it' },
    };
    const titleFor = (agent: Asker['agent']) => requestFor(request, { agent, files: [] });
    expect(titleFor({ name: 'Ada (worker)' })).toMatchObject({ title: 'Ada (worker), an agent Codex started, wants to run a command' });
    expect(titleFor({})).toMatchObject({ title: 'An agent Codex started wants to run a command' });
  });

  it.each<[string, CodexQuestion[], RequestAnswer, object]>([
    [
      'an option',
      [question('store', ['SQLite', 'Postgres'])],
      { kind: 'question', answers: { store: { selected: ['SQLite'] } } },
      { store: { answers: ['SQLite'] } },
    ],
    [
      'an option and words beside it',
      [question('store', ['SQLite', 'Postgres'])],
      { kind: 'question', answers: { store: { selected: ['Postgres'], words: 'with pgvector' } } },
      { store: { answers: ['Postgres', 'user_note: with pgvector'] } },
    ],
    [
      'words and none of the options',
      [question('store', ['SQLite', 'Postgres'])],
      { kind: 'question', answers: { store: { selected: [], words: 'a file' } } },
      { store: { answers: ['None of the above', 'user_note: a file'] } },
    ],
    [
      'words where there are no options',
      [question('name')],
      { kind: 'question', answers: { name: { selected: [], words: 'apack' } } },
      { name: { answers: ['user_note: apack'] } },
    ],
    [
      'an answer to each of two asked in the same words',
      [question('fe', ['React'], { question: 'Which?' }), question('be', ['Koa'], { question: 'Which?' })],
      { kind: 'question', answers: { fe: { selected: ['React'] }, be: { selected: ['Koa'] } } },
      { fe: { answers: ['React'] }, be: { answers: ['Koa'] } },
    ],
  ])('is answered with %s as its own client does', (_, asked, answer, answers) => {
    expect(resultOf(questions(...asked), answer)).toEqual({ answers });
  });

  it('is a form where an answer is a secret, which is asked for apart from the conversation', () => {
    const request = questions(question('token', [], { isSecret: true }), question('region', ['EU', 'US']));
    expect(requestFor(request, itself)).toEqual({
      kind: 'input',
      title: 'Codex needs your input',
      fields: [
        { id: 'token', label: 'The token?', secret: true },
        {
          id: 'region',
          label: 'The region?',
          secret: false,
          options: [
            { id: 'EU', label: 'EU' },
            { id: 'US', label: 'US' },
          ],
        },
      ],
    });
    expect(resultOf(request, { kind: 'input', values: { token: 's3cret', region: 'EU' } })).toEqual({
      answers: { token: { answers: ['user_note: s3cret'] }, region: { answers: ['EU'] } },
    });
  });

  it('is nothing to ask of the user where no question is in it', () => {
    expect(asksNothing(questions())).toBe(true);
    expect(asksNothing(questions(question('store')))).toBe(false);
  });
});

describe('its sessions', () => {
  it('that it has no more are none to read, and one it is asked to rename is said to be gone', async () => {
    const gone = randomUUID();
    expect(await codexAgent.sessions.read(gone)).toBeUndefined();
    await expect(codexAgent.sessions.rename(gone, 'A name')).rejects.toThrow('no rollout found');
  });

  it('are called by what was typed first, and have that alone for their user: nothing of what stood above it', async () => {
    const above = { history: 'Someone said: tides', attached: 'A page: lists' };
    const { ref, ended } = await turn('say one', above);
    await ended;
    expect(await codexAgent.sessions.list({ limit: 1 })).toMatchObject([{ ref, title: 'say one' }]);
    expect((await codexAgent.sessions.read(ref))?.turns).toMatchObject([{ user: 'say one', reply: 'one' }]);
  });

  it('are not taken for gone where it is the agent that can not be started', async () => {
    featureSettingsOf('agents').set({ path: ['agents', 'codex'], value: {} });
    await expect(codexAgent.fork(sessionAt('thread-1'), { kept: [], dropped: [] })).rejects.toThrow('A test run starts only the Codex');
  });
});
