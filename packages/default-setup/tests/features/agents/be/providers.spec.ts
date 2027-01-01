// What every agent has to do for the app, whichever it is: the same cases, each run with a process that speaks as that
// agent's CLI does. An agent that is added passes them by a line in `AGENTS`. A recording plays them with the programs
// themselves, so a case has nothing in it that a real one could not do (`needsFakes` where it has to).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import type { AgentModel, AskedRequest, SessionAt, SessionFolder } from '#features/agents/be/provider.ts';
import { agentProviders } from '#features/agents/be/providers/index.ts';
import { settingsOf } from '#features/agents/be/settings-schema.ts';
import type { PermissionRequest } from '#features/agents/be/types.ts';
import { settingsOf as featureSettingsOf } from '#generated/settings.ts';
import { askedOn, type AgentId } from '../../../_support/agent-programs.ts';
import {
  agentsAtWork,
  inMode,
  listener,
  PIXEL,
  PLAIN_SESSION,
  takeTurn,
  toldTo,
  type HeardTurn,
  type TunableTurn,
} from './_support/agents-at-work.ts';
import { AGENTS } from './_support/chats.ts';
import { modelIn, ownSkillsOf, put, skillIn, THEIRS, theirsIn, tidyIn, tracesIn, type Traces } from './_support/named-programs.ts';
import { repositoryAt } from './_support/repository-folder.ts';

const work = agentsAtWork();

it('covers every agent the app has', () => {
  expect(AGENTS.map(({ provider }) => provider)).toEqual(agentProviders());
});

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider, free, strict, refusal }) => {
  const turn = (text: string, over: Parameters<typeof takeTurn>[3] = {}) => takeTurn(provider, work.folder, text, over);
  const sessionAt = (ref: string): SessionAt => ({
    ...PLAIN_SESSION,
    ref,
    cwd: work.folder,
    settings: () => settingsOf(provider.settings),
  });
  /** What it says it was told, in a turn that goes on with the session */
  const recalled = async (ref: string | undefined) => {
    const recalling = await turn('recall', { ref });
    expect(await recalling.ended).toEqual({ outcome: 'done' });
    return recalling.text;
  };
  const finished = async (text: string, over: Parameters<typeof turn>[1] = {}) => {
    const heard = await turn(text, over);
    expect(await heard.ended).toEqual({ outcome: 'done' });
    return heard;
  };
  /** A session of these turns, what the agent calls each, and what each used */
  const converse = async (...texts: string[]) => {
    let ref: string | undefined;
    const turns: string[] = [];
    const used: Array<HeardTurn['usage']> = [];
    for (const text of texts) {
      const heard = await finished(text, { ref });
      turns.push(heard.turn);
      used.push(heard.usage);
      ref = heard.ref;
    }
    return { ref: ref!, turns, used };
  };
  /** Has a file be there for it to read */
  const leave = (name: string) => writeFileSync(join(work.folder, name), `the contents of ${name}\n`);
  const allowing = (request: AskedRequest) => (request as PermissionRequest).choices.find(({ allows }) => allows)!.id;
  /** Approves the plan it asks about, to be carried out in the mode of that id */
  const approve = async (heard: TunableTurn, mode = 'edits') => {
    const { id } = await heard.asks();
    heard.set(inMode(provider, mode));
    heard.running.answer(id, { kind: 'plan', decision: 'approve' });
  };

  describe('a turn', () => {
    it('is heard as it is written, with the session it is in, what it is called and what it used', async () => {
      const heard = await turn('say one two three');
      expect(await heard.ended).toEqual({ outcome: 'done' });

      expect(heard.text).toBe('one two three');
      expect(heard.pieces).toBeGreaterThan(1);
      expect(heard.sessions[0]).toEqual({ ref: expect.stringMatching(/./), cwd: work.folder });
      expect(heard.turn).not.toBe('');
      expect(heard.usage.tokens).toEqual(expect.objectContaining({ input: 100, output: 3, cacheRead: 20 }));
      expect(heard.late).toEqual([]);
    });

    it('has each thing it says a paragraph of its own, and its thinking apart', async () => {
      const heard = await turn('think how hard is it then say first then say second');
      await heard.ended;
      expect(heard.thinking).toBe('how hard is it');
      expect(heard.text).toBe('first\n\nsecond');
    });

    it('says each tool it uses, with what it was called with and what came of it', async () => {
      leave('notes.txt');
      const heard = await turn('read notes.txt then say done');
      await heard.ended;
      const [tool] = heard.tools.values();
      expect(tool.kind).toBe('read');
      expect(tool.summary).toContain('notes.txt');
      expect(JSON.stringify(tool.details.input)).toContain('notes.txt');
      expect(tool.details.output).toContain('the contents of notes.txt');
      expect(heard.states).toEqual(['running', 'ok']);
    });

    it('says what its tools do, whatever it calls them', async () => {
      const heard = await turn('run make tides then write notes.txt hello there then say done', { settings: free });
      await heard.ended;
      expect([...heard.tools.values()].map(({ kind }) => kind)).toEqual(['run', expect.stringMatching(/^(write|edit)$/)]);
    });

    it('says which files it changed', async () => {
      const heard = await turn('write notes.txt hello there then say done');
      await heard.ended;
      expect(readFileSync(join(work.folder, 'notes.txt'), 'utf8')).toBe('hello there\n');
      expect(heard.changed).toEqual([join(work.folder, 'notes.txt')]);
    });

    it('sees the images it is given', async () => {
      const heard = await turn('look', { images: [{ mimeType: 'image/png', data: PIXEL }] });
      await heard.ended;
      expect(heard.text).toBe('I was shown: image/png of 70 bytes');
    });

    it('takes up what is attached, or a picture, where nothing is typed', async () => {
      const images = [{ mimeType: 'image/png', data: PIXEL }];
      const { ref, text } = await finished('', { attached: 'look', images });
      expect(text).toBe('I was shown: image/png of 70 bytes');
      expect((await finished('', { images })).text).toBe('I heard: ');
      expect(await recalled(ref)).toBe('I was told: look | recall');
    });

    it("has the thread's instructions beside its own, and the folders it was given beside its own", async () => {
      const beside = join(dirname(work.folder), 'beside');
      mkdirSync(beside);
      const heard = await turn('rules Answer in one line', { instructions: 'Answer in one line', addDirs: [beside] });
      await heard.ended;
      expect(heard.text).toBe('My rules: Answer in one line');
      expect(toldTo(work.agents)).toContain(JSON.stringify(beside));
    });

    it('goes on where a folder that it was given is gone by now', async () => {
      const heard = await turn('write notes.txt words then say done', { addDirs: [join(dirname(work.folder), 'gone')] });
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.text).toBe('done');
      expect(readFileSync(join(work.folder, 'notes.txt'), 'utf8')).toBe('words\n');
    });

    it("goes on past what can't be read, as another version of the agent may write it, and has the agent go on past what it asks so", async () => {
      work.needsFakes();
      const heard = await turn('say before then mumble then say after');
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.text).toBe('before\n\nafter');
      await expect(heard.asks()).rejects.toThrow('asked nothing');
    });

    it('fails with what the agent says went wrong', async () => {
      const heard = await turn('say hello then read notes.txt then fail the model is overloaded');
      expect(await heard.ended).toEqual({ outcome: 'failed', error: refusal('the model is overloaded') });
      expect(heard.text).toBe('hello');
    });

    it('fails with how the agent ended, where it went without a word', async () => {
      work.needsFakes();
      const heard = await turn('say hello then die');
      const end = await heard.ended;
      expect(end).toMatchObject({ outcome: 'failed', error: expect.stringContaining(`${provider.name} ended with exit code 3`) });
      expect((await (await turn('say here again')).ended).outcome).toBe('done');
    });

    it('is told apart from one that goes on in another session at the same time', async () => {
      const [one, other] = await Promise.all([turn('wait go then say left'), turn('say right')]);
      await other.ended;
      work.agents.release('go');
      await one.ended;
      expect([one.text, other.text]).toEqual(['left', 'right']);
      expect(one.ref).not.toBe(other.ref);
    });
  });

  describe('the model that it is on', () => {
    const folder = (over: Partial<SessionFolder> = {}): SessionFolder => ({ ...PLAIN_SESSION, cwd: work.folder, ...over });
    const found = (where = folder()) => provider.modelsIn(where, new AbortController().signal);
    /** What a turn says that it runs on, and its model is asked on, for one of its models */
    const nameOf = ({ id, runs = id }: AgentModel) => runs;
    /** What the models were asked on since this was last asked */
    let told = 0;
    beforeEach(() => void (told = 0));
    const asked = () => {
      const all = askedOn(work.agents);
      const since = all.slice(told);
      told = all.length;
      return since;
    };

    it('is the one that it says it has itself, which thinks as much as it says of that', async () => {
      const { models, own } = await found();
      expect(models.map(({ label }) => label)).not.toContain('');
      expect(new Set(models.map(({ id }) => id)).size).toBe(models.length);
      const its = models.find(({ id }) => id === own)!;
      expect(its.efforts).toContain(its.effort);
      const on = { model: nameOf(its), effort: its.effort };
      const heard = await finished('say done');
      expect(heard.runsOn).toEqual({ ...on, fast: false });
      expect(asked()).toEqual([on]);
    });

    it('is the one that was chosen, which it stays on, while how much that thinks is chosen for a turn alone', async () => {
      const { models, own } = await found();
      const its = models.find(({ id }) => id === own)!;
      const chosen = models.find((model) => nameOf(model) !== nameOf(its) && model.efforts.length > 1)!;
      const effort = chosen.efforts.find((each) => each !== chosen.effort)!;
      const one = await finished('say one', { settings: { model: chosen.id, effort } });
      const on = { model: nameOf(chosen), effort };
      expect(one.runsOn).toMatchObject(on);
      expect(asked()).toMatchObject([on]);

      const byItself = chosen.effort ?? expect.not.stringMatching(effort);
      const two = await finished('say two', { ref: one.ref });
      expect(two.runsOn).toMatchObject({ model: nameOf(chosen), effort: byItself });
      expect(asked()).toMatchObject([{ model: nameOf(chosen), effort: byItself }]);

      // What shortens the session is asked on what is chosen by then
      const { heard, sink } = listener();
      await provider.compact({ ...sessionAt(two.ref), settings: () => settingsOf(provider.settings, { model: own, effort }) }, sink);
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.runsOn).toMatchObject({ model: nameOf(its), effort });
      expect(asked().at(-1)).toMatchObject({ model: nameOf(its), effort });
    });

    it('is one that it does not list, where that was chosen, and thinks as much as was chosen with that', async () => {
      const heard = await finished('say done', { settings: { model: 'fake-large', effort: 'high' } });
      expect(heard.runsOn).toMatchObject({ model: 'fake-large', effort: 'high' });
      expect(asked()).toMatchObject([{ model: 'fake-large', effort: 'high' }]);
    });

    it('answers fast where that was chosen, for that turn alone', async () => {
      const { models } = await found();
      const chosen = models.find(({ fast, isFast }) => fast && !isFast)!;
      const one = await finished('say one', { settings: { model: chosen.id, fast: true } });
      expect(one.runsOn).toEqual({ model: nameOf(chosen), effort: chosen.effort, fast: true });
      expect(asked()).toEqual([{ model: nameOf(chosen), effort: chosen.effort, speed: expect.stringMatching(/./) }]);
      const two = await finished('say two', { ref: one.ref });
      expect(two.runsOn).toEqual({ model: nameOf(chosen), effort: chosen.effort, fast: false });
      expect(asked()).toEqual([{ model: nameOf(chosen), effort: chosen.effort }]);
    });

    it('is said not to answer fast, and why, where that was chosen for one that can not', async () => {
      const heard = await finished('say done', { settings: { model: 'fake-large', fast: true } });
      expect(heard.runsOn).toMatchObject({ fast: false, withoutFast: 'The model it is on has none.' });
      expect(asked()[0]).not.toHaveProperty('speed');
    });

    it('is the one that the folder names, where that is trusted', async () => {
      const { models, own } = await found();
      const its = models.find(({ id }) => id === own)!;
      const named = models.find((model) => nameOf(model) !== nameOf(its) && model.efforts.length > 1)!;
      const effort = named.efforts.find((each) => each !== named.effort)!;
      await repositoryAt(work.folder);
      await put(modelIn(work.folder, { id: named.id, effort }));

      const there = await found();
      expect(there.own).toBe(named.id);
      expect(there.models.find(({ id }) => id === named.id)).toEqual({ ...named, effort });
      const trusted = await finished('say done');
      expect(trusted.runsOn).toMatchObject({ model: nameOf(named), effort });
      expect(asked()).toMatchObject([{ model: nameOf(named), effort }]);

      expect(await found(folder({ trustsRepository: false }))).toMatchObject({ own });
      const others = await finished('say done', { trustsRepository: false });
      expect(others.runsOn).toMatchObject({ model: nameOf(its), effort: its.effort });
      expect(asked()).toMatchObject([{ model: nameOf(its), effort: its.effort }]);
    });
  });

  describe('a skill that its user calls by its name', () => {
    beforeEach(() => put(tidyIn(work.folder)));

    it('goes to its model with the words after the name', async () => {
      const heard = await finished('/tidy rules Sweep the floor then say done');
      expect(heard.text).toBe('My rules: Sweep the floor\n\ndone');
      expect(await recalled(heard.ref)).toBe('I was told: rules Sweep the floor then say done | recall');
    });

    it('does so below what was said without the agent, what is attached and a picture, which the next turn knows of as well', async () => {
      const heard = await finished('/tidy rules Sweep the floor & tides & lists then look', {
        history: 'Someone said: tides',
        attached: 'A page: lists',
        images: [{ mimeType: 'image/png', data: PIXEL }],
      });
      expect(heard.text).toBe('My rules: Sweep the floor, tides, lists\n\nI was shown: image/png of 70 bytes');
      const next = await finished('/tidy rules tides & lists & moons', { ref: heard.ref, unheard: 'Someone said: moons' });
      expect(next.text).toBe('My rules: tides, lists, moons');
    });

    it('is none where it has none of that name, or where a message begins with a path: those are words', async () => {
      expect((await finished('/sweep the floor')).text).toBe('I heard: /sweep the floor');
      expect((await finished('/tmp/notes.txt is full')).text).toBe('I heard: /tmp/notes.txt is full');
    });

    it('is not called by what its user did not type: what was said before, what they attached, and what a flow said', async () => {
      const named = '/tidy and $tidy are its names';
      const asks = 'rules Sweep the floor & are its names then say done';
      for (const over of [{ history: named }, { attached: named }, { history: named, attached: named, composed: true }])
        expect((await finished(asks, over)).text).toBe('My rules: are its names\n\ndone');
      expect((await finished('/tidy say done', { composed: true })).text).toBe('I heard: /tidy say done');
      expect((await finished('rules Sweep the floor & $tidy then say done', { composed: true })).text).toBe('My rules: none\n\ndone');
    });

    it('is offered by that name with what it is for, its user’s own wherever they are, and that of the folder there', async () => {
      await put(skillIn(ownSkillsOf(provider.id as AgentId), 'greet', 'Says hello', 'Be polite.'));
      const { signal } = new AbortController();
      const offeredIn = async (folder?: SessionFolder) =>
        (await provider.skillsIn(folder, signal)).skills.filter(({ name }) => name === 'tidy' || name === 'greet');
      const greet = { name: 'greet', description: expect.stringMatching(/^Says hello/) };
      const tidy = { name: 'tidy', description: expect.stringMatching(/^Keeps a place tidy/) };
      const there = await offeredIn({ cwd: work.folder, ...PLAIN_SESSION });
      expect(there.toSorted((a, b) => a.name.localeCompare(b.name))).toEqual([greet, tidy]);
      expect(await offeredIn()).toEqual([greet]);
      expect((await finished('/greet rules Be polite')).text).toBe('My rules: Be polite');
    });

    it('is offered as soon as it is written, by an agent that was asked before too', async () => {
      const folder = { cwd: work.folder, ...PLAIN_SESSION };
      const offered = async () => (await provider.skillsIn(folder, new AbortController().signal)).skills.map(({ name }) => name);
      expect(await offered()).not.toContain('greet');
      await put(skillIn(ownSkillsOf(provider.id as AgentId), 'greet', 'Says hello', 'Be polite.'));
      expect(await offered()).toContain('greet');
    });
  });

  describe('what a turn used', () => {
    it('is that of the turn alone, however long its session is by then, and in a copy of that as well', async () => {
      const { ref, turns, used } = await converse('say one', 'say two');
      const whole = await provider.fork(sessionAt(ref), { kept: turns, dropped: [] });
      const cut = await provider.fork(sessionAt(ref), { kept: turns.slice(0, 1), dropped: turns.slice(1) });
      for (const copy of [whole, cut]) used.push((await finished('say three', { ref: copy!.ref })).usage);
      provider.close?.();
      used.push((await finished('say four', { ref })).usage);

      const [{ tokens, cost }] = used;
      expect(tokens).toMatchObject({ input: 100, output: 1, cacheRead: 20 });
      // Not every agent says what it cost
      const [sameTokens, sameCost] = [used.map(() => tokens), used.map(() => cost && expect.closeTo(cost, 6))];
      expect(used.map((each) => each.tokens)).toEqual(sameTokens);
      expect(used.map((each) => each.cost)).toEqual(sameCost);
    });

    it('is what each answer of its model took, and those to an agent that it started for the turn', async () => {
      const alone = await finished('run make it then say done', { settings: free });
      expect(alone.usage.tokens).toMatchObject({ input: 200, output: 1, cacheRead: 40 });
      // It starts the agent, waits for it and says that it is done, and the agent uses a tool and says so
      const helped = await finished('delegate run make it then say done', { settings: free });
      expect(helped.usage.tokens).toMatchObject({ input: 500, cacheRead: 100 });
    });

    it('has what it thought with told apart', async () => {
      const { usage } = await finished('think well now then say one');
      expect(usage.tokens).toMatchObject({ input: 100, output: 3, cacheRead: 20, reasoning: 2 });
      expect((await finished('say one')).usage.tokens).not.toHaveProperty('reasoning');
    });

    it('is nothing where its model gave no answer', async () => {
      const heard = await turn('fail the model is overloaded');
      expect(await heard.ended).toMatchObject({ outcome: 'failed' });
      expect(heard.usage).toEqual({});
    });
  });

  describe('what it asks', () => {
    it('is asked before a command is run, by what is run', async () => {
      const heard = await turn('run make it then say done');
      const { id, request } = await heard.asks();
      expect(request).toMatchObject({ kind: 'permission', input: { command: expect.stringContaining('make it') }, about: 'make it' });
      expect(heard.states).toEqual(['running']);
      heard.running.answer(id, { kind: 'permission', choice: allowing(request) });

      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.states).toEqual(['running', 'ok']);
      expect(heard.text).toBe('done');
      expect(heard.withdrawn).toEqual([]);
    });

    it('is not asked where its settings allow everything', async () => {
      const heard = await turn('run make it then write notes.txt hello then say done', { settings: free });
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.states).toEqual(['running', 'ok', 'running', 'ok']);
      await expect(heard.asks()).rejects.toThrow('asked nothing');
    });

    it('is asked before a file is changed where its settings say so, by what is changed', async () => {
      const heard = await turn('write notes.txt hello then say done', { settings: strict });
      const { id, request } = await heard.asks();
      expect(request).toMatchObject({ kind: 'permission' });
      expect(JSON.stringify(request)).toContain('notes.txt');
      expect(existsSync(join(work.folder, 'notes.txt'))).toBe(false);
      heard.running.answer(id, { kind: 'permission', choice: allowing(request) });
      await heard.ended;
      expect(heard.changed).toEqual([join(work.folder, 'notes.txt')]);
    });

    it('is a question, answered by an option or in words', async () => {
      // Codex asks one as it plans, and no other time
      const heard = await turn('ask Which colour? red, blue then ask And why? because, no reason', { settings: inMode(provider, 'plan') });
      for (const answer of [{ selected: ['blue'] }, { selected: [], words: 'it is calm' }]) {
        const { id, request } = await heard.asks();
        if (request.kind !== 'question') throw new Error(`It asked for ${request.kind}`);
        const [{ id: question, options }] = request.questions;
        expect(options).toHaveLength(2);
        heard.running.answer(id, { kind: 'question', answers: { [question]: answer } });
      }
      await heard.ended;
      expect(heard.text).toMatch(/^You chose blue\.\n\nYou chose .*it is calm\.$/);
    });

    it('is taken back when it goes on without the answer', async () => {
      work.needsFakes();
      const heard = await turn('wonder Which colour? red, blue then say blue it is');
      const { id } = await heard.asks();
      work.agents.release('wonder');
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.withdrawn).toEqual([id]);
      expect(heard.text).toBe('blue it is');
    });

    it('is a plan, which is changed as the user says and then carried out', async () => {
      const heard = await turn('plan one storey then say built', { settings: inMode(provider, 'plan') });
      const first = await heard.asks();
      expect(first.request).toEqual({ kind: 'plan', plan: 'one storey' });
      heard.running.answer(first.id, { kind: 'plan', decision: 'revise', words: 'plan two storeys then say built higher' });
      const second = await heard.asks();
      expect(second.request).toEqual({ kind: 'plan', plan: 'two storeys' });
      heard.set(inMode(provider, 'edits'));
      heard.running.answer(second.id, { kind: 'plan', decision: 'approve' });

      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.text).toBe('built higher');
    });

    it('is a plan, which is made anew where another mode was chosen as it waited, and is carried out in that one', async () => {
      const heard = await turn('plan one storey then say built', { settings: inMode(provider, 'plan') });
      const { id: first } = await heard.asks();
      heard.set(inMode(provider, 'everything'));
      await heard.running.retune();
      heard.set(inMode(provider, 'plan'));
      const words = 'plan two storeys then run make it then say built higher';
      heard.running.answer(first, { kind: 'plan', decision: 'revise', words });
      const { id: second, request } = await heard.asks();
      expect(request).toEqual({ kind: 'plan', plan: 'two storeys' });
      heard.set(inMode(provider, 'everything'));
      heard.running.answer(second, { kind: 'plan', decision: 'approve' });

      expect(await heard.ended).toEqual({ outcome: 'done' });
      await expect(heard.asks()).rejects.toThrow('asked nothing');
      expect(heard.text).toBe('built higher');
      expect(heard.modes).toEqual([]);
    });
  });

  it('has a server that wants something of its user be told no, as the chat can not ask that yet, and says so', async () => {
    work.needsFakes();
    const heard = await finished('use mcp__asker__wants {} then say done', { settings: free });
    expect(heard.unasked).toEqual([{ server: 'asker', message: 'Which name?' }]);
    expect(heard.states).toEqual(['running', 'ok']);
    expect(heard.text).toBe('done');
  });

  it('says of a tool it is not allowed that it was denied, and goes on without it', async () => {
    const heard = await turn('run make it then say done');
    const { id, request } = await heard.asks();
    const no = (request as PermissionRequest).choices.find(({ allows }) => !allows)!.id;
    heard.running.answer(id, { kind: 'permission', choice: no });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.states.at(-1)).toBe('denied');
    expect(heard.states).not.toContain('ok');
    expect(heard.text).toBe('done');
  });

  describe('why nothing comes for now', () => {
    it.each([
      ['with what its model answered', 'again 529', { kind: 'retry', status: 529 }],
      ['where its model gave no answer', 'again nothing', { kind: 'retry' }],
    ])('is said as it asks again, %s, until something comes', async (_, step, delay) => {
      const heard = await turn(`say one then read notes.txt then ${step} then wait answer then say two then wait end`);
      await settles(() => expect(heard.delays).toHaveLength(1));
      const { at: _at, ...said } = heard.delays[0] as { at?: number };
      expect(said).toEqual(delay);
      work.agents.release('answer');
      await settles(() => expect(heard.text).toBe('one\n\ntwo'));
      expect(heard.delays.slice(1), 'before the turn is over').toEqual([undefined]);
      work.agents.release('end');
      expect(await heard.ended).toEqual({ outcome: 'done' });
    });

    it('is said while it shortens the conversation, and no longer', async () => {
      const heard = await turn('say one then read notes.txt then shorten then wait answer then say two');
      await settles(() => expect(heard.delays).toEqual([{ kind: 'compacting' }]));
      work.agents.release('shorten');
      await settles(() => expect(heard.delays).toEqual([{ kind: 'compacting' }, undefined]));
      work.agents.release('answer');
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.text).toBe('one\n\ntwo');
    });
  });

  describe('a turn that is stopped', () => {
    it('ends as one the user stopped, and says nothing after it', async () => {
      const heard = await turn('say hello then wait for-ever then say goodbye');
      await expect.poll(() => heard.text).toBe('hello');
      heard.running.stop();
      expect(await heard.ended).toEqual({ outcome: 'stopped' });
      expect(heard.text).toBe('hello');
      expect(heard.late).toEqual([]);
    });

    it('ends so before it has said a word', async () => {
      const heard = await turn('wait for-ever');
      heard.running.stop();
      expect(await heard.ended).toEqual({ outcome: 'stopped' });
    });

    it.each([
      ['a permission', 'run make it', 'edits'],
      ['a plan', 'plan one storey', 'plan'],
    ])('ends so while it waits for %s', async (_, text, mode) => {
      const heard = await turn(text, { settings: inMode(provider, mode) });
      await heard.asks();
      heard.running.stop();
      expect(await heard.ended).toEqual({ outcome: 'stopped' });
    });

    it('leaves the session as one to go on with', async () => {
      const heard = await turn('say hello then wait for-ever');
      await expect.poll(() => heard.text).toBe('hello');
      heard.running.stop();
      await heard.ended;
      expect(await recalled(heard.ref)).toBe('I was told: say hello then wait for-ever | recall');
    });
  });

  describe('a session', () => {
    it('knows what was said in it before, also once the agent was started again', async () => {
      const { ref } = await converse('say one', 'say two');
      provider.close?.();
      expect(await recalled(ref)).toBe('I was told: say one | say two | recall');
    });

    it('is told what was said in the thread that it has not heard', async () => {
      const { ref } = await converse('say one');
      const heard = await turn('recall', { ref, unheard: 'Someone said: two', history: 'Someone said: one, two' });
      await heard.ended;
      expect(heard.ref).toBe(ref);
      expect(heard.startedOver).toEqual([]);
      expect(toldTo(work.agents)).toContain('Someone said: two');
      expect(toldTo(work.agents)).not.toContain('Someone said: one, two');
    });

    it('is started afresh where the agent has it no more, which it says, and told all that was said', async () => {
      const gone = '11111111-2222-4333-8444-555555555555';
      const heard = await turn('say here', { ref: gone, unheard: 'Someone said: two', history: 'Someone said: one, two' });
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(heard.text).toBe('here');
      expect(heard.ref).not.toBe(gone);
      expect(heard.startedOver).toEqual([undefined]);
      expect(toldTo(work.agents)).toContain('Someone said: one, two');
    });

    it('is copied as it is then, or up to a turn, and goes on by itself', async () => {
      const { ref, turns } = await converse('say one', 'say two');
      const whole = await provider.fork(sessionAt(ref), { kept: turns, dropped: [] });
      const first = await provider.fork(sessionAt(ref), { kept: turns.slice(0, 1), dropped: turns.slice(1) });
      expect([whole?.kept, first?.kept]).toEqual([turns, turns.slice(0, 1)]);

      expect(await recalled(ref)).toBe('I was told: say one | say two | recall');
      expect(await recalled(first?.ref)).toBe('I was told: say one | recall');
      expect(await recalled(whole?.ref)).toBe('I was told: say one | say two | recall');
    });

    it('is without the turns that are dropped from it, also once the agent was started again', async () => {
      const { ref, turns } = await converse('say one', 'say two', 'say three');
      provider.close?.();
      const cut = await provider.fork(sessionAt(ref), { kept: turns.slice(0, 1), dropped: turns.slice(1) });
      expect(await recalled(cut?.ref)).toBe('I was told: say one | recall');
    });

    it('keeps what was said in it elsewhere, as in a terminal, until the first turn that is dropped from it', async () => {
      const { ref, turns } = await converse('say one', 'say elsewhere', 'say three');
      // The thread knows nothing of the second
      const cut = await provider.fork(sessionAt(ref), { kept: turns.slice(0, 1), dropped: turns.slice(2) });
      expect(cut?.kept).toEqual(turns.slice(0, 1));
      expect(await recalled(cut?.ref)).toBe('I was told: say one | say elsewhere | recall');
    });

    it('is without a turn that planned and then did it, where that is dropped', async () => {
      const { ref, turns } = await converse('say one');
      const planned = await turn('plan one storey then say built', { ref, settings: inMode(provider, 'plan') });
      await approve(planned);
      await planned.ended;
      const cut = await provider.fork(sessionAt(planned.ref), { kept: turns, dropped: [planned.turn] });
      expect(await recalled(cut?.ref)).toBe('I was told: say one | recall');
    });

    it('has all of a turn that planned and then did it, where what came after that is dropped', async () => {
      const planned = await turn('plan one storey then say built', { settings: inMode(provider, 'plan') });
      await approve(planned);
      await planned.ended;
      const asItWas = await provider.fork(sessionAt(planned.ref), { kept: [planned.turn], dropped: [] });
      const next = await turn('say two', { ref: planned.ref });
      await next.ended;
      const cut = await provider.fork(sessionAt(next.ref), { kept: [planned.turn], dropped: [next.turn] });
      expect(await recalled(cut?.ref)).toBe(await recalled(asItWas?.ref));
    });

    it('is cut again as it was the first time, for a copy calls its turns what they were called', async () => {
      const { ref, turns } = await converse('say one', 'say two', 'say three');
      const once = await provider.fork(sessionAt(ref), { kept: turns.slice(0, 2), dropped: turns.slice(2) });
      const heard = await turn('say more', { ref: once!.ref });
      await heard.ended;
      const twice = await provider.fork(sessionAt(heard.ref), { kept: turns.slice(0, 1), dropped: [turns[1], heard.turn] });
      expect(await recalled(twice?.ref)).toBe('I was told: say one | recall');
    });

    it('has nothing to copy or to cut where the agent has it no more, or has none of what is kept in it', async () => {
      const { ref, turns } = await converse('say one', 'say two');
      const [gone, later] = [sessionAt('11111111-2222-4333-8444-555555555555'), sessionAt(ref)];
      expect(await provider.fork(gone, { kept: ['a/b'], dropped: ['c/d'] })).toBeUndefined();
      for (const kept of [['a/b'], []]) expect(await provider.fork(later, { kept, dropped: turns })).toBeUndefined();
    });

    it('is shortened to a summary, and goes on from that', async () => {
      const { ref } = await converse('say one', 'say two');
      const { heard, sink } = listener();
      await provider.compact(sessionAt(ref), sink);
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(await recalled(heard.ref)).toBe('I was told: A summary of 2 messages | recall');
    });

    it('says how full it is, in numbers that can be kept', async () => {
      const heard = await turn('say one two three');
      await heard.ended;
      const window = heard.usage.window ?? (await provider.readWindow?.(sessionAt(heard.ref), new AbortController().signal));
      expect(window).toMatchObject({ tokens: expect.any(Number), max: 200_000, percentage: expect.any(Number) });
      expect(JSON.parse(JSON.stringify(window))).toEqual(window);
    });

    it('is found by what was said in it, read turn by turn, and renamed', async () => {
      leave('notes.txt');
      const { ref } = await converse('say one', 'read notes.txt then say two');
      await converse('say something else');

      const listed = await provider.sessions.list({ cwd: work.folder, limit: 10 });
      expect(listed.find((session) => session.ref === ref)).toMatchObject({ title: 'say one', cwd: work.folder });
      expect(await provider.sessions.list({ limit: 1 })).toHaveLength(1);
      expect(await provider.sessions.list({ cwd: '/another/folder', limit: 10 })).toEqual([]);

      const read = await provider.sessions.read(ref);
      expect(read?.turns).toMatchObject([
        { user: 'say one', reply: 'one' },
        { user: 'read notes.txt then say two', reply: 'two' },
      ]);
      // Where one that was read is cut, as one that was had here is
      const cut = await provider.fork(sessionAt(ref), { kept: [read!.turns[0].ref], dropped: [read!.turns[1].ref] });
      expect(await recalled(cut?.ref)).toBe('I was told: say one | recall');
      expect(provider.sessions.nameOf(ref)).toBe(ref);
      expect(provider.sessions.commandFor(ref)).toContain(ref);

      await provider.sessions.rename(ref, 'The one about one');
      expect((await provider.sessions.read(ref))?.title).toBe('The one about one');
      expect(await provider.sessions.read('no-such-session')).toBeUndefined();
    });
  });

  describe('what the repository it works in names', () => {
    const { named, runs } = THEIRS[provider.id as AgentId];
    let programs: Traces;
    beforeEach(async () => {
      programs = await tracesIn(join(dirname(work.folder), 'ran'));
      await repositoryAt(work.folder);
      await put(theirsIn(work.folder, programs));
      leave('notes.txt');
    });

    it('is said, with nothing of it started', async () => {
      expect((await provider.namedIn(work.folder)).map(({ what }) => what)).toEqual(named);
      expect(await programs.ran()).toEqual([]);
    });

    it('runs where it is trusted', async () => {
      const heard = await turn('say done');
      expect(await heard.ended).toEqual({ outcome: 'done' });
      expect(await programs.ran()).toEqual(runs);
    });

    it('does not run where it is not trusted, and the agent may do there what it is set to', async () => {
      const text = 'read notes.txt then run make it then write a.txt words then say done';
      const heard = await turn(text, { settings: free, trustsRepository: false });
      await expect(heard.asks()).rejects.toThrow('The turn ended and asked nothing more');
      expect(await heard.ended).toEqual({ outcome: 'done' });

      const careful = await turn('run make it then say done', { settings: strict, trustsRepository: false });
      const { id, request } = await careful.asks();
      careful.running.answer(id, { kind: 'permission', choice: allowing(request) });
      expect(await careful.ended).toEqual({ outcome: 'done' });
      expect(await programs.ran()).toEqual([]);
    });

    it('runs in a session that goes on once it is trusted, which asks no more than any other', async () => {
      const heard = await turn('say one', { settings: free, trustsRepository: false });
      expect(await heard.ended).toEqual({ outcome: 'done' });
      const next = await turn('run make it then say done', { ref: heard.ref, settings: free });
      await expect(next.asks()).rejects.toThrow('The turn ended and asked nothing more');
      expect(await programs.ran()).toEqual(runs);
    });
  });

  describe('beside any thread', () => {
    it('answers one question, with its system prompt, however long what it is given is', async () => {
      work.agents.answerOneShotsWith('feat: a thing');
      // More than a system takes on a command line, which counts bytes, and no more than either agent takes, which count otherwise
      const text = `What changed? ${'全部 '.repeat(160_000)}`;
      expect(await provider.ask({ system: 'Write one line', text, cwd: work.folder })).toBe('feat: a thing');
      const told = JSON.stringify(work.agents.journal());
      expect(told).toContain('Write one line');
      expect(told).toContain(text);
    });

    it('says why it has no answer, and nothing else', async () => {
      work.agents.refuseOneShotsWith('the model is overloaded');
      const asked = provider.ask({ system: 'Write one line', text: 'What changed?', cwd: work.folder });
      await expect(asked).rejects.toEqual(new Error(`${provider.name} ended with exit code 1: ${refusal('the model is overloaded')}`));
    });

    it('says that nobody is signed in', async () => {
      work.agents.signOut();
      expect(await provider.account()).toBeUndefined();
    });

    it('says who is signed in, and what is wrong where it can not be asked', async () => {
      work.needsFakes();
      expect(await provider.account()).toBe('user@example.com');
      provider.close?.();
      const program = join(work.folder, 'broken');
      writeFileSync(program, '#!/bin/sh\necho out of order >&2\nexit 9\n', { mode: 0o700 });
      featureSettingsOf('agents').set({ path: ['agents', provider.id], value: { program } });
      await expect(provider.account()).rejects.toThrow(`${provider.name} ended with exit code 9: out of order`);
    });

    it("reads and changes the user's configuration by key, and leaves the rest of it", async () => {
      const { read, write } = provider.config;
      // The one table of its configuration in which Codex takes any key and gives it back
      expect(await read('desktop.other')).toBeUndefined();
      await write('desktop.thing', 'first');
      await write('desktop.other', { deep: [1] });
      expect(await read('desktop')).toEqual({ thing: 'first', other: { deep: [1] } });
      expect(await read('desktop.other.deep')).toEqual([1]);
      await write('desktop.other', false);
      expect(await read('desktop')).toEqual({ thing: 'first', other: false });
    });
  });
});
