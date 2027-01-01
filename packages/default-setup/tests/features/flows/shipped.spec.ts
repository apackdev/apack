// The example flows that this pack ships: each does nothing until a user turns it on, and then what it says.
import type { AttentionItem } from '@apackdev/sdk/define';
import { getFlowEvents } from '@apackdev/sdk/framework';
import { settles } from '@apackdev/sdk/testing';
import { startApp, type TestApp } from '@apackdev/tools/testing/harness';
import { beforeEach, describe, expect, it } from 'vitest';
import { runs } from '#features/flows/run/history.ts';
import { flows } from '#features/flows/services.ts';
import { all, byId } from '#features/flows/views.ts';
import { pagesService } from '#features/pages/service.ts';
import { create, transact } from '#generated/ears.ts';
import { ask } from '#generated/events.ts';
import { packId } from '#generated/ref.ts';
import { flows as shipped } from '../../../src/flows/index.ts';
import { answered } from '../../_support/asks.ts';
import { agentsAtWork, toldTo } from '../agents/be/_support/agents-at-work.ts';

const work = agentsAtWork();
let app: TestApp;
let told: () => (string | undefined)[][];
beforeEach(async () => {
  app = await startApp({ systems: ['flows'] });
  const attention = app.watchView('flows', 'attention');
  told = () => {
    const last = attention.updates.at(-1);
    return last?.ok ? (last.value as readonly AttentionItem[]).map(({ title, detail }) => [title, detail]) : [];
  };
});

const idOf = (name: string) => `${packId}/${name}`;
/** Turns an example on, and has something happen until it has run on that */
async function runsOn(name: string, happens: () => void): Promise<void> {
  const flow = idOf(name);
  const before = runs({ flow, limit: 50 }).length;
  if (!byId({ id: flow })!.enabled) await answered(ask('flows', 'setEnabled', { id: flow, enabled: true }));
  await settles(() => {
    happens();
    expect(runs({ flow, limit: 50 }).length).toBeGreaterThan(before);
  });
  await settles(() => expect(runs({ flow, limit: 50 }).map(({ status, error }) => error ?? status)).not.toContain('active'));
}

it('are off, wait for what the app tells of, and have nothing wrong with them', () => {
  const ids = shipped.map(({ id }) => idOf(id));
  const listed = all().filter(({ id }) => ids.includes(id));
  expect(listed.map(({ id }) => id).toSorted()).toEqual(ids.toSorted());
  expect(listed.flatMap(({ id, enabled, problems }) => (enabled ? [`${id} is on`] : problems))).toEqual([]);
  const waitedFor = shipped.flatMap(({ triggers }) => triggers.flatMap(({ on }) => ('event' in on ? [on.event] : [])));
  expect(waitedFor.filter((event) => !getFlowEvents().has(event))).toEqual([]);
});

describe('one that tells of an agent that failed', () => {
  const threadId = () => create('Thread', { topic: 'Roof', instructions: '', status: 'Open', timestamp: 1 });

  it('says in which thread, and why', async () => {
    const turn = { threadId: threadId(), turnId: 'Turn-1', agent: 'codex', outcome: 'failed' };
    await runsOn('agent-failed', () => flows.emit('agent.turn.ended', { ...turn, error: 'No tokens are left' }));
    await settles(() => expect(told()).toContainEqual(['An agent failed in “Roof”', 'No tokens are left']));
    await runsOn('agent-failed', () => flows.emit('agent.turn.ended', turn));
    await settles(() => expect(told()).toContainEqual(['An agent failed in “Roof”', 'No reason was given.']));
    await runsOn('agent-failed', () => flows.emit('agent.turn.ended', { ...turn, threadId: 'Thread-gone' }));
    await settles(() => expect(told()).toContainEqual(['An agent failed in “a deleted thread”', 'No reason was given.']));
  });

  it('says nothing of one that did what it was asked', async () => {
    const turn = { threadId: threadId(), turnId: 'Turn-1', agent: 'codex', outcome: 'done' };
    await runsOn('agent-failed', () => flows.emit('agent.turn.ended', turn));
    expect(told()).toEqual([]);
  });
});

describe('one that sums up the open threads', () => {
  const thread = (topic: string, said: string[], more: { status?: string; archived?: boolean } = {}) =>
    transact(() => {
      const thread = create('Thread', { topic, instructions: '', status: 'Open', timestamp: 1, ...more });
      // Stored in another order than they were said in, and one that waits
      create('Message', { thread, text: 'waits', sender: 'user', status: 'queued', timestamp: 9 });
      for (const [index, text] of said.entries().toArray().toReversed()) {
        create('Message', { thread, place: index + 1, text, sender: index % 2 === 0 ? 'user' : 'assistant', timestamp: index });
      }
    });
  const runIt = async () => {
    const { id, label, triggers } = byId({ id: idOf('open-threads') })!;
    await answered(ask('flows', 'runNow', { flow: { id, label, triggers }, trigger: 'morning', payload: {} }));
    await settles(() => expect(runs({ flow: id, limit: 1 })[0]).toMatchObject({ status: 'completed' }));
  };

  it('has an agent read what was said last in those that are not done', async () => {
    thread('Roof', ['one', 'two', 'three', 'four', 'five']);
    thread('Garden', ['planted'], { status: 'Done' });
    thread('Cellar', ['flooded'], { archived: true });
    work.agents.answerOneShotsWith('Roof: five things were said');
    await runIt();
    await settles(() => expect(told()).toEqual([['Your open threads this morning', 'Roof: five things were said']]));
    const asked = toldTo(work.agents) + JSON.stringify(work.agents.journal().map((entry) => entry.asked));
    expect(asked).toContain('# Roof\\nassistant: two\\nuser: three\\nassistant: four\\nuser: five');
    expect(asked).not.toMatch(/user: one|waits|planted|flooded/);
  });

  it('says nothing when none is open', async () => {
    await runIt();
    expect(told()).toEqual([]);
  });
});

it('one that answers a page tagged “ask” puts the answer under it, and leaves pages with other tags alone', async () => {
  const [plans, ideas] = [pagesService.add({ title: 'Plans', content: 'How many tiles?' }), pagesService.add({ title: 'Ideas' })];
  work.agents.answerOneShotsWith('Thirty.');
  const tag = (id: typeof plans, tags: string[]) => () => {
    pagesService.change(id, { tags: [] });
    pagesService.change(id, { tags });
  };
  await runsOn('ask-about-page', tag(ideas, ['later']));
  expect(pagesService.list(ideas)).toEqual([]);
  await runsOn('ask-about-page', tag(plans, ['ask']));
  await settles(() => expect(told()).toContainEqual(['“Plans” was answered', 'The answer is on a subpage.']));
  expect(pagesService.list(plans)[0]).toMatchObject({ title: 'Answer to Plans', content: 'Thirty.' });
  expect(work.agents.journal().findLast(({ asked }) => asked)!.asked).toContain('How many tiles?');
});
