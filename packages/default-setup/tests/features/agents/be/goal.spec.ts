// A goal: an agent goes on towards it turn after turn, until it says it is there. What the fake does in each of those
// turns is what the goal's text says.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { takeGoalTurn } from '#features/agents/be/goal.ts';
import { changeSession, queuedTurnsOf } from '#features/agents/be/repository.ts';
import { modeNow } from '#features/agents/be/session-settings.ts';
import { startTurn } from '#features/agents/be/turn.ts';
import type { AgentGoal } from '#features/agents/be/types.ts';
import { MAX_GOAL_TURNS } from '#features/agents/limits.ts';
import { transact } from '#generated/ears.ts';
import { agentsAtWork, toldTo } from './_support/agents-at-work.ts';
import { AGENTS, chatWith } from './_support/chats.ts';

const work = agentsAtWork();

describe.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))('$name', ({ provider, free }) => {
  const chat = () => {
    const one = chatWith(work, provider, free);
    const setGoal = (text: string, turns = 0) => {
      const goal: AgentGoal = { text, state: 'active', turns };
      transact(() => changeSession(one.session().id, { goal }));
      return goal;
    };
    return {
      ...one,
      setGoal,
      /** Sets it a goal, and has it start on it */
      worksTowards: (text: string, turns = 0) =>
        transact(() => {
          takeGoalTurn({ session: one.session().id, thread: one.thread }, setGoal(text, turns));
          startTurn(queuedTurnsOf(one.thread)[0].id);
        }),
    };
  };

  it('is worked towards in turn after turn, until the agent says it is there', async () => {
    const one = chat();
    one.worksTowards('wait go then say on it');
    one.setGoal('say all of it is done: GOAL_MET', 1);
    work.agents.release('go');
    expect(await one.quiet()).toMatchObject({ state: 'done' });
    expect(one.shown()).toEqual([
      'assistant: on it',
      'assistant: all of it is done: GOAL_MET',
      'system: Goal reached: say all of it is done: GOAL_MET',
    ]);
    expect(one.session().goal).toMatchObject({ state: 'reached', turns: 2 });
    expect(toldTo(work.agents)).toContain('Go on working towards your goal');
  });

  it('is gone on with after a message of the user s, which goes first', async () => {
    const one = chat();
    one.worksTowards('wait go then say on it');
    one.say('say as you say');
    one.setGoal('say GOAL_MET', 1);
    work.agents.release('go');
    await one.quiet();
    expect(one.shown()).toEqual([
      'assistant: on it',
      'user: say as you say',
      'assistant: as you say',
      'assistant: GOAL_MET',
      'system: Goal reached: say GOAL_MET',
    ]);
  });

  it.each([
    ['stopped', 'wait for-ever', 'stopped'],
    ['failed', 'fail the model is overloaded', 'failed'],
  ])('is left as it is by a turn that is %s, and gone on with by the next that is done', async (_, text, state) => {
    const one = chat();
    one.worksTowards(text);
    if (state === 'stopped') one.stop();
    expect(await one.quiet()).toMatchObject({ state });
    expect(one.turns()).toHaveLength(1);
    one.setGoal('say GOAL_MET', 1);
    one.say('say as you say');
    await one.quiet();
    expect(one.shown().at(-1)).toBe('system: Goal reached: say GOAL_MET');
  });

  it('is not planned for, where the thread is set to plan, which it does again after that', async () => {
    const one = chat();
    one.work('plan');
    one.worksTowards('say on it', MAX_GOAL_TURNS - 2);
    await one.quiet();
    expect(one.turns()).toMatchObject([{ state: 'done' }, { state: 'done' }]);
    // How full a session is, Claude Code is asked apart, in the mode in which it changes nothing
    const told = toldTo(work.agents)
      .split('\n')
      .filter((line) => !line.includes('"/context"'));
    expect(told.join('\n')).not.toMatch(/"mode":"plan"|"--permission-mode","plan"/);
    expect(modeNow(one.session())?.id).toBe('plan');
  });

  it('has no file read in that it names, for the agent is told of it anew with every turn', async () => {
    writeFileSync(join(work.folder, 'notes.txt'), 'words');
    const one = chat();
    one.worksTowards('look @notes.txt', MAX_GOAL_TURNS - 1);
    await one.quiet();
    expect(one.shown()[0]).toBe('assistant: I was shown: nothing');
  });

  it('is given up after so many turns that did not reach it', async () => {
    const one = chat();
    one.worksTowards('say on it', MAX_GOAL_TURNS - 1);
    await one.quiet();
    expect(one.turns()).toHaveLength(1);
    expect(one.session().goal).toMatchObject({ state: 'ended', turns: MAX_GOAL_TURNS });
    expect(one.shown().at(-1)).toContain(`Goal not reached after ${MAX_GOAL_TURNS} turns: say on it`);
  });
});
