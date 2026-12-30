// The pack's backend stopping is not the process ending: a reload replaces the pack's code in a process that goes on, and
// whatever the old code had started is then held by nothing. What it started is ended here.
import { expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { isHeld } from '#features/agents/be/turn.ts';
import { onShutdown } from '#features/hooks.ts';
import { agentsAtWork, allGone, toldTo } from './agents/be/_support/agents-at-work.ts';
import { AGENTS, chatWith } from './agents/be/_support/chats.ts';

const work = agentsAtWork();

it.each(AGENTS.map((agent) => ({ name: agent.provider.name, ...agent })))(
  'ends every turn of $name that is under way, and one that is still being started never is',
  async ({ provider, free }) => {
    const [first, second, starting] = [1, 2, 3].map(() => chatWith(work, provider, free));
    for (const one of [first, second]) {
      one.say('say hello then wait for-ever');
      await settles(() => expect(one.shown().at(-1)).toContain('hello'));
    }
    starting.say('say never');

    onShutdown();

    expect([first, second, starting].map(({ thread }) => isHeld(thread))).toEqual([false, false, false]);
    await allGone(work.agents);
    expect(toldTo(work.agents)).not.toContain('say never');
  },
);
