// What the app knows of an agent's models, and what is chosen of them: in a thread, before there is one and for new ones. What an
// agent itself makes of what it is told is in `providers.spec.ts`.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { send, type Where } from '#features/agents/be/agents.ts';
import { agentCommands } from '#features/agents/be/commands.ts';
import { fork } from '#features/agents/be/fork.ts';
import { modelInWords } from '#features/agents/be/models.ts';
import type { AgentModel } from '#features/agents/be/provider.ts';
import { findSession, sessionsOf } from '#features/agents/be/repository.ts';
import { settingsNow } from '#features/agents/be/session-settings.ts';
import { agentViews } from '#features/agents/be/views.ts';
import { labelOfEffort } from '#features/agents/model-choice.ts';
import { threadQueries } from '#features/threads/be/repository/index.ts';
import { settingsOf } from '#generated/settings.ts';
import { agentsAtWork, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, chatWith, quietIn, reply, saysLate, scope } from './_support/chats.ts';

const work = agentsAtWork();
const settings = () => settingsOf('agents');
afterEach(() => void vi.restoreAllMocks());

describe.each(AGENTS.map((agent, index) => ({ name: agent.provider.name, ...agent, other: AGENTS[1 - index].provider })))(
  '$name',
  ({ provider, other }) => {
    const { id: agent } = provider;
    const look = (where: Where) => agentCommands.findModels(where, scope);
    const found = (where: Where) => agentViews.models(where);
    const chosen = (where: Where) => agentViews.chosen(where);

    /** A chat whose agent has said which models it has, and two of those: one that can do more than the other */
    const chatWithModels = async () => {
      const one = chatWith(work, provider);
      const where = { threadId: one.thread };
      await look(where);
      const { models, own } = found(where);
      const [large, small] = [models.find(({ fast, isFast }) => fast && !isFast)!, models.find(({ fast }) => !fast)!];
      const more = large.efforts.find((effort) => !small.efforts.includes(effort))!;
      /** What the thread was told beside what was said in it */
      const warnings = () => one.shown().filter((line) => line.startsWith('system:'));
      return { one, where, models, its: models.find(({ id }) => id === own)!, large, small, more, warnings };
    };
    /** What a turn says that it runs on, for one of its models */
    const nameOf = ({ id, runs = id }: AgentModel) => runs;

    it('has none that are known until it is asked, and then those that it has where the thread works, with the one it is on', async () => {
      const one = chatWith(work, provider);
      const where = { threadId: one.thread };
      expect(found(where)).toEqual({ models: [], isFromElsewhere: true });
      const byItself = { isByItself: true, isEffortChosen: false, fast: false };
      const inEdits = { mode: 'edits', isModeHeld: false, isInTurn: false, settings: settingsNow(one.session()) };
      expect(chosen(where)).toEqual({ agent, folder: work.folder, ...inEdits, ...byItself });
      await look(where);
      expect(found(where)).not.toHaveProperty('isFromElsewhere');
      const { models, own } = found(where);
      const { effort } = models.find(({ id }) => id === own)!;
      expect(effort).toBeDefined();
      expect(chosen(where)).toMatchObject({ model: own, effort, ...byItself });
      expect(sessionsOf(one.thread)).toHaveLength(1);
      expect(found({ agent: other.id, folder: work.folder })).toEqual({ models: [], isFromElsewhere: true });
    });

    it('may be on another in another folder, which it is asked in as well, and is kept for each of the last twenty', async () => {
      const here = { agent, folder: work.folder };
      await look(here);
      const { models, own } = found(here);
      const another = models.find(({ id, efforts }) => id !== own && efforts.length > 0)!;
      const folders = Array.from({ length: 20 }, (_, index) => join(dirname(work.folder), `another-${index}`));
      for (const folder of folders) await mkdir(folder);
      const [there, ...others] = folders.map((folder) => ({ agent, folder }));

      // Which models it has is much the same, but not what it goes by
      const elsewhere = { models: models.map(({ effort: _effort, isFast: _isFast, ...model }) => model), isFromElsewhere: true };
      expect(found(there)).toEqual(elsewhere);
      expect(chosen(there)).toMatchObject({ isByItself: true });
      expect(chosen(there)).not.toHaveProperty('model');
      vi.spyOn(provider, 'modelsIn').mockResolvedValue({ models, own: another.id });
      await look(there);
      expect([chosen(here).model, chosen(there).model]).toEqual([own, another.id]);
      for (const where of others.slice(1)) await look(where);
      expect([chosen(here).model, chosen(there).model]).toEqual([own, another.id]);
      await look(others[0]);
      expect(chosen(here)).not.toHaveProperty('model');
      expect([there, ...others].map((where) => chosen(where).model)).toEqual(folders.map(() => another.id));
    });

    it('still has those that it said last where it can not be asked, which says why', async () => {
      const { where } = await chatWithModels();
      const before = found(where);
      const file = join(work.folder, 'notes.txt');
      await writeFile(file, 'No program');
      provider.close?.();
      settings().set({ path: ['agents', agent, 'program'], value: file });
      const why = { kind: 'not-there', message: `${provider.name} wasn't found at "${file}"` };
      await expect(look(where)).rejects.toMatchObject(why);
      expect(found(where)).toEqual(before);
    });

    it('is on the one that is chosen, and keeps of what else was chosen what that one has as well', async () => {
      const { one, where, large, small, more } = await chatWithModels();
      one.choose({ model: large.id, effort: more, fast: true });
      expect(one.session().settings).toEqual({ model: large.id, effort: more, fast: true });
      expect(chosen(where)).toMatchObject({ model: large.id, effort: more, isEffortChosen: true, fast: true });
      one.choose({ model: small.id });
      expect(one.session().settings).toEqual({ model: small.id });
      expect(chosen(where)).toMatchObject({ model: small.id, isEffortChosen: false, fast: false });
      expect(chosen(where)).not.toHaveProperty('isByItself');

      const [least] = small.efforts;
      one.choose({ effort: least });
      one.choose({ model: large.id });
      expect(one.session().settings).toEqual({ model: large.id, effort: least });
      one.choose({ effort: null });
      expect(one.session().settings).toEqual({ model: large.id });
      // It may know one that it doesn't list, and what that has nobody knows
      one.choose({ effort: more });
      one.choose({ model: 'fake-large' });
      expect(chosen(where)).toMatchObject({ model: 'fake-large', effort: more });
    });

    it('refuses what a model has not got, with what it has', async () => {
      const { one, where, small, large } = await chatWithModels();
      const refused = (message: string) => expect.objectContaining({ kind: 'invalid', message });
      const has = new Intl.ListFormat('en').format(small.efforts.map(labelOfEffort));
      const noEffort = refused(`${small.label} has no effort “nonsense”. It has ${has}.`);
      expect(() => one.choose({ model: small.id, effort: 'nonsense' })).toThrow(noEffort);
      const noFastMode = refused(`${small.label} has no fast mode.`);
      expect(() => one.choose({ model: small.id, fast: true })).toThrow(noFastMode);
      one.choose({ model: small.id });
      expect(() => one.choose({ effort: 'nonsense' })).toThrow(noEffort);
      // A message that it was chosen for is not said either
      expect(() => one.say('say one', { effort: 'nonsense' })).toThrow(noEffort);
      expect(one.shown()).toEqual([]);
      const threads = threadQueries.all().length;
      expect(() =>
        send({ ...where, threadId: undefined, agent, folder: work.folder, text: 'say one', model: small.id, fast: true }, scope),
      ).toThrow(noFastMode);
      expect(threadQueries.all()).toHaveLength(threads);
      one.choose({ model: large.id, fast: true });
      expect(one.session().settings).toEqual({ model: large.id, fast: true });
    });

    it('says what its turn runs on, which holds until something else is chosen', async () => {
      const { one, where, its, small } = await chatWithModels();
      one.say('say one');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.session()).toMatchObject({ settings: {}, model: nameOf(its), effort: its.effort, fast: false });
      expect(chosen(where)).toEqual({
        agent,
        folder: work.folder,
        mode: 'edits',
        isModeHeld: false,
        isInTurn: false,
        settings: settingsNow(one.session()),
        model: its.id,
        effort: its.effort,
        isEffortChosen: false,
        fast: false,
      });

      const [least] = small.efforts;
      one.say('say two', { model: small.id, effort: least });
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.session()).toMatchObject({ settings: { model: small.id, effort: least }, model: nameOf(small), effort: least });
      expect(modelInWords(one.session())).toBe(`${small.label}, ${least} effort`);
      // A copy goes on as it is
      const { threadId } = fork({ threadId: one.thread, messageId: threadQueries.messages(one.thread).at(-1)!.id }, scope);
      expect(chosen({ threadId })).toEqual(chosen(where));

      one.choose({ effort: null });
      expect(one.session()).not.toHaveProperty('effort');
      one.choose({ model: its.id });
      expect(chosen(where)).toMatchObject({ model: its.id, effort: its.effort, isEffortChosen: false });
      one.say('say three');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.session()).toMatchObject({ model: nameOf(its), effort: its.effort });
    });

    it('is on what was chosen while a turn went on, whatever that turn still says of itself', async () => {
      const { one, where, small, large } = await chatWithModels();
      one.say('wait go then say one', { model: large.id });
      await settles(() => expect(toldTo(work.agents)).toContain('wait go'));
      const [least] = small.efforts;
      one.choose({ model: small.id, effort: least });
      work.agents.release('go');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(chosen(where)).toMatchObject({ model: small.id, effort: least, isEffortChosen: true });
      expect(one.session()).not.toHaveProperty('fast');
      one.say('say two');
      await one.quiet();
      expect(one.session()).toMatchObject({ model: nameOf(small), effort: least });
    });

    it('keeps fast mode that was chosen with another model while a turn went on that has none, which the thread is told once', async () => {
      const { one, small, large, warnings } = await chatWithModels();
      one.set({ model: small.id, fast: true });
      one.say('wait go then say one');
      await settles(() => expect(warnings()).toEqual([expect.stringContaining("can't use fast mode here, so it is off now.")]));
      one.choose({ model: large.id, fast: true });
      work.agents.release('go');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect(one.session().settings).toEqual({ model: large.id, fast: true });
      expect(warnings()).toHaveLength(1);
      one.say('say two');
      await one.quiet();
      expect(one.session()).toMatchObject({ model: nameOf(large), fast: true });
    });

    it('keeps fast mode that was chosen with another model before a turn said that its own has none', async () => {
      const { one, small, large, warnings } = await chatWithModels();
      one.set({ model: small.id, fast: true });
      const { release } = saysLate(provider, 'runsOn');
      one.say('say one then wait go');
      await settles(() => expect(one.shown()).toContain('assistant: one'));
      one.choose({ model: large.id, fast: true });
      release();
      work.agents.release('go');
      expect(await one.quiet()).toMatchObject({ state: 'done' });
      expect([one.session().settings, warnings()]).toEqual([{ model: large.id, fast: true }, []]);
    });

    it('keeps fast mode that was chosen anew after a turn said that it has none, until the agent begins again and says so then', async () => {
      const { one, small, warnings } = await chatWithModels();
      const isSaid = () => [one.session().settings.fast, warnings().length];
      one.set({ model: small.id, fast: true });
      one.say('plan # A house then say built', { mode: 'plan' });
      const asked = await one.asked();
      expect(isSaid()).toEqual([undefined, 1]);
      one.set({ fast: true });
      reply(asked, { kind: 'plan', decision: 'approve' });
      await one.quiet();
      // Codex carries it out in a turn of its own, and Claude Code goes on as it began
      if (provider === AGENTS[0].provider) {
        expect(isSaid()).toEqual([true, 1]);
        one.say('say one');
        await one.quiet();
      }
      expect(isSaid()).toEqual([undefined, 2]);
    });

    it('is not to answer fast any more where another that was chosen while a plan waited can not, which carries it out', async () => {
      const { one, large, warnings } = await chatWithModels();
      one.set({ model: large.id, fast: true });
      one.say('plan # A house then say built', { mode: 'plan' });
      const asked = await one.asked();
      // Nothing is known of this one, so nothing is refused
      one.choose({ model: 'fake-large' });
      expect(one.session().settings).toMatchObject({ model: 'fake-large', fast: true });
      reply(asked, { kind: 'plan', decision: 'approve' });
      await one.quiet();
      // Codex carries it out in a turn of its own, and Claude Code goes on as it began
      if (provider === AGENTS[0].provider) {
        one.say('say one');
        await one.quiet();
      }
      expect(one.session().settings).not.toHaveProperty('fast');
      expect(warnings()).toHaveLength(1);
    });

    it('is not to answer fast any more where it says that it can not, which the thread is told once', async () => {
      const one = chatWith(work, provider);
      // Nothing is known of its models yet, so nothing is refused
      one.choose({ fast: true });
      const [own, value] = {
        'claude-code': ['availableModels', ['mini']],
        'codex': ['features.fast_mode', false],
      }[agent] as [string, unknown];
      await provider.config.write(own, value);
      one.say('say one');
      await one.quiet();
      const said = expect.stringMatching(new RegExp(`^system: ⚠️ ${provider.name} can't use fast mode here, so it is off now\\. \\w`));
      expect(one.shown()).toEqual(['user: say one', said, 'assistant: one']);
      expect(one.session()).toMatchObject({ settings: {}, fast: false });
      one.say('say two');
      await one.quiet();
      expect(one.shown().slice(3)).toEqual(['user: say two', 'assistant: two']);
      const where = { threadId: one.thread };
      await look(where);
      const why = { kind: 'invalid', message: `${provider.name} can't use fast mode here. ${found(where).withoutFast}` };
      expect(() => one.choose({ model: 'default', fast: undefined })).not.toThrow();
      const fast = found(where).models.find((model) => model.fast)!;
      expect(() => one.choose({ model: fast.id, fast: true })).toThrow(expect.objectContaining(why));
    });

    it('is in a new thread on what is set for those, and on what is chosen with its first message', async () => {
      const { large, small, more } = await chatWithModels();
      settings().set({ path: ['agents', agent], value: { ...settings().get()?.agents[agent], model: large.id, effort: more, fast: true } });
      const ofNew = { agent, folder: work.folder };
      expect(chosen(ofNew)).toMatchObject({ model: large.id, effort: more, isEffortChosen: true, fast: true });
      const asSet = send({ ...ofNew, text: 'say one' }, scope);
      expect(findSession(asSet.threadId, agent)?.settings).toEqual({ model: large.id, effort: more, fast: true });
      expect(chosen({ ...ofNew, model: small.id })).toMatchObject({ model: small.id, isEffortChosen: false, fast: false });
      const asChosen = send({ ...ofNew, text: 'say one', model: small.id }, scope);
      expect(findSession(asChosen.threadId, agent)?.settings).toEqual({ model: small.id });
      for (const { threadId } of [asSet, asChosen]) expect(await quietIn(threadId)).toMatchObject({ state: 'done' });
    });
  },
);
