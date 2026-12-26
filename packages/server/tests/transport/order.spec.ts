// In what order a window's asks and tells are handled, and what it hears of them: checked in every order that the window,
// the two directions of its link and the database's watches, whose waits are on the schedule's clock, can take turns in.
import { everyOrder, type Schedule } from '@apackdev/orderings';
import { scheduledPair } from '@apackdev/link/testing';
import { expect, it } from 'vitest';
import { testRootEvents, type TestRuntimeStartOptions } from '@apackdev/sdk/testing';
import { MEMOS, startMemoApp, type Heard } from '../_support/memo-app.ts';

let clock: NonNullable<TestRuntimeStartOptions['clock']> = { now: () => 0, after: () => () => {} };
const app = startMemoApp({ clock: { now: () => clock.now(), after: (ms, run) => clock.after(ms, run) } });

let opened = 0;
/**
 * Runs `scenario` in every order, each with no memos, a window of its own and a name to begin the texts of its memos with,
 * and then the check it returned. Answers how many orders there were
 */
const inEveryOrder = (scenario: (window: ReturnType<typeof app.openWindow>, schedule: Schedule, name: string) => () => void) =>
  everyOrder((schedule) => {
    clock = schedule.clock;
    app.empty();
    const name = `window:${++opened}`;
    const window = app.openWindow(name, scheduledPair(schedule));
    const check = scenario(window, schedule, name);
    return () => {
      // The schedule is over, so nothing carries the news that the window closed
      window.gone();
      check();
    };
  });

// The one is the system's, the other a command's
it.each(['CREATE', 'create'])('handles what a window asks (%s) and tells in the order it did', async (ask) => {
  const orders = await inEveryOrder((window, schedule, name) => {
    const made: unknown[] = [];
    const stop = testRootEvents.onOutgoing(({ event }) => event.type === 'ADDED' && made.push(event.text));
    const tell = (text: string) => window.backend.tell(MEMOS, { type: 'ADD', text });
    schedule.does(
      'the window',
      [
        'asks and tells at once',
        () => {
          window.ask(ask, { text: `${name} 1` });
          tell(`${name} 2`);
        },
      ],
      ['tells', () => tell(`${name} 3`)],
    );
    return () => {
      stop();
      expect(made).toEqual([`${name} 1`, `${name} 2`, `${name} 3`]);
      expect(window.heard.slice(1)).toEqual([
        ['told', MEMOS, { type: 'ADDED', text: `${name} 1` }],
        ['answered', ask, `${name} 1`],
        ['told', MEMOS, { type: 'ADDED', text: `${name} 2` }],
        ['told', MEMOS, { type: 'ADDED', text: `${name} 3` }],
      ]);
    };
  });
  expect(orders).toBeGreaterThan(100);
});

it('shows a window what changed before it is answered, or told because of it', async () => {
  const orders = await inEveryOrder((window, schedule, name) => {
    window.follow();
    schedule.does('the window', [
      'asks and tells',
      () => {
        window.ask('CREATE', { text: `${name} system` });
        window.ask('create', { text: `${name} command` });
        window.backend.tell(MEMOS, { type: 'ADD', text: `${name} told` });
      },
    ]);
    /** What it was shown last before it heard this */
    const shownBefore = (isIt: (heard: Heard) => boolean) =>
      window.heard.slice(0, window.heard.findIndex(isIt)).findLast(([kind]) => kind === 'shown')?.[1];
    return () => {
      expect(shownBefore(([kind, ask]) => kind === 'answered' && ask === 'CREATE')).toContain(`${name} system`);
      expect(shownBefore(([kind, ask]) => kind === 'answered' && ask === 'create')).toContain(`${name} command`);
      for (const text of [`${name} system`, `${name} command`, `${name} told`]) {
        expect(shownBefore(([kind, , event]) => kind === 'told' && (event as { text?: string }).text === text)).toContain(text);
      }
    };
  });
  expect(orders).toBeGreaterThan(100);
});
