// How a client that has to know what became of an event it told finds out: the backend says so to the connection the event
// came on, before it answers whatever that connection asks next.
import { listen, join, dial, memoryPair, type Port } from '@apackdev/link';
import { expect, it } from 'vitest';
import { clientEnd, refusedTell, tellAndWait, type ClientConnection } from '../../src/transport/client-end.ts';

/** A client of a backend whose only system is `memo-pack/memos`, and what that system was told */
function connected() {
  const [here, there] = memoryPair();
  const told: unknown[] = [];
  const answersNothing: Port['ask'] = (_to, _name, _args, _progress, done) => {
    done({ ok: false, failure: { kind: 'unavailable', message: 'Nothing answers that' } });
    return () => {};
  };
  const backendLink = listen(there);
  const toClient = join(backendLink, {
    ...clientEnd((to, event) => {
      const { type } = event as { type: string };
      if (to === 'memo-pack/memos') told.push(event);
      else toClient.tell('host/application', { type: 'SYSTEM_ERROR', title: refusedTell(to, type), message: `Unknown system: "${to}"` });
    }),
    ask: answersNothing,
  });
  const listeners = new Set<(event: { type: string }) => void>();
  const connection: ClientConnection = {
    port: join(
      dial(here),
      clientEnd((_to, event) => {
        for (const listener of listeners) listener(event as { type: string });
      }),
    ),
    hear: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return { connection, told, listeners, end: () => backendLink.close() };
}

it('resolves once the event was handled, and says why no system takes it, each its own', async () => {
  const { connection, told, listeners } = connected();
  const taken = { type: 'ADD_MEMO', text: 'milk' };
  const [first, second, third] = [
    tellAndWait(connection, 'memo-pack/memos', taken).then(() => [...told]),
    tellAndWait(connection, 'memo-pack/nobody', { type: 'ADD_MEMO' }),
    tellAndWait(connection, 'memo-pack/memos', { type: 'CLEAR' }),
  ];
  await expect(second).rejects.toThrow('Unknown system: "memo-pack/nobody"');
  expect(await first).toContainEqual(taken);
  await third;
  expect(told).toEqual([taken, { type: 'CLEAR' }]);
  expect(listeners.size, 'nothing is listened for once it is known').toBe(0);
});

it('says so when the connection ends before that is known', async () => {
  const { connection, end } = connected();
  const telling = tellAndWait(connection, 'memo-pack/memos', { type: 'ADD_MEMO' });
  end();
  await expect(telling).rejects.toThrow('The link closed');
});
