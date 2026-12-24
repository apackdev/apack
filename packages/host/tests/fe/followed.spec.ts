// A value of the host's a window holds: this connection's, or the last one while there is none
import { afterEach, expect, it, vi } from 'vitest';
import { createFollowed, type FollowView } from '../../src/fe/followed.ts';

afterEach(() => vi.restoreAllMocks());

/** What each connection followed, for the test to answer */
function connections() {
  const followed: { next(value: number): void; over(why: string): void; stop: ReturnType<typeof vi.fn> }[] = [];
  const follow: FollowView<number> = (next, over) => {
    const stop = vi.fn();
    followed.push({ next, over, stop });
    return stop;
  };
  const value = createFollowed('counter', follow);
  const seen: unknown[] = [];
  value.subscribe(() => seen.push([value.status(), value.value()]));
  return { value, followed, seen };
}

it('is loading until its connection has a value, which connecting waits for', async () => {
  const { value, followed, seen } = connections();
  expect([value.status(), value.value()]).toEqual(['loading', undefined]);

  const connected = value.connect();
  followed[0]!.next(1);
  await connected;
  followed[0]!.next(2);

  expect(seen).toEqual([
    ['loading', undefined],
    ['ready', 1],
    ['ready', 2],
  ]);
});

it('keeps its last value while disconnected, and until the next connection has one', async () => {
  const { value, followed } = connections();
  const first = value.connect();
  followed[0]!.next(1);
  await first;

  value.disconnect();
  expect(followed[0]!.stop).toHaveBeenCalledOnce();
  expect([value.status(), value.value()]).toEqual(['disconnected', 1]);

  const second = value.connect();
  expect([value.status(), value.value()]).toEqual(['loading', 1]);
  followed[1]!.next(7);
  await second;
  expect([value.status(), value.value()]).toEqual(['ready', 7]);
});

it('takes nothing more of a past connection', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { value, followed } = connections();
  const first = value.connect();
  first.catch(() => {});
  const second = value.connect();
  followed[0]!.next(1);
  followed[0]!.over('late');

  await expect(first).rejects.toThrow('The connection ended');
  expect(followed[0]!.stop).toHaveBeenCalledOnce();
  expect([value.status(), value.value()]).toEqual(['loading', undefined]);

  followed[1]!.next(2);
  await second;
  expect(value.value()).toBe(2);
});

it('says why a connection will have no value, without giving up the one it holds', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { value, followed } = connections();
  const first = value.connect();
  followed[0]!.next(1);
  await first;

  const second = value.connect();
  followed[1]!.over('No view "counter" of "host/packs"');
  await expect(second).rejects.toThrow('No view "counter" of "host/packs"');
  expect([value.status(), value.value()]).toEqual(['disconnected', 1]);

  const third = value.connect();
  value.disconnect();
  await expect(third).rejects.toThrow('The connection ended');
});

it('leaves a view that answered at once and was disconnected by whoever heard it', async () => {
  const stop = vi.fn();
  const value = createFollowed<number>('counter', (next) => {
    next(1);
    return stop;
  });
  value.subscribe(() => {
    if (value.status() === 'ready') value.disconnect();
  });
  value.connect().catch(() => {});
  expect(value.status()).toBe('disconnected');
  expect(stop).toHaveBeenCalledOnce();
});

it('tells every listener whatever another does, and one added meanwhile only of the next change', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { value, followed } = connections();
  const added = vi.fn();
  const stop = value.subscribe(() => {
    stop();
    value.subscribe(added);
    throw new Error('broken listener');
  });
  const heard = vi.fn();
  value.subscribe(heard);

  const connected = value.connect();
  expect(heard).toHaveBeenCalledOnce();
  expect(added).not.toHaveBeenCalled();
  followed[0]!.next(1);
  await connected;
  expect(added).toHaveBeenCalledOnce();
});
