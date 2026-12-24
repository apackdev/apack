// A port's ask as a promise: how it ended, its progress, and what giving up on it does
import type { Port } from '@apackdev/state';
import { expect, it, vi } from 'vitest';
import { _askOver } from '../../src/events/index.ts';

type Asked = Parameters<Port['ask']>;

/** A port that keeps what was asked, for the test to answer */
function desk() {
  const asked: Asked[] = [];
  const left = vi.fn();
  const port: Pick<Port, 'ask'> = {
    ask: (...ask) => {
      asked.push(ask);
      return left;
    },
  };
  return { port, asked, left };
}

it('asks once, and resolves with how it ended, a refusal included', async () => {
  const { port, asked, left } = desk();
  const answered = _askOver(port, 'memos/memos', 'rename', { id: 'Memo-1' }, {}, { private: true });
  const refused = _askOver(port, 'memos/memos', 'rename', {});

  const [first, second] = asked;
  expect([first![0], first![1], first![2], first![5]]).toEqual(['memos/memos', 'rename', { id: 'Memo-1' }, { private: true }]);
  first![4]({ ok: true, value: 'renamed' });
  second![4]({ ok: false, failure: { kind: 'notFound', message: 'No such memo' } });

  await expect(answered).resolves.toEqual({ ok: true, value: 'renamed' });
  await expect(refused).resolves.toEqual({ ok: false, failure: { kind: 'notFound', message: 'No such memo' } });
  expect(left).not.toHaveBeenCalled();
});

it('hears the progress on the way', async () => {
  const { port, asked } = desk();
  const heard = vi.fn();
  const answer = _askOver(port, 'memos/memos', 'import', {}, { heard });

  asked[0]![3](1);
  asked[0]![3](2);
  asked[0]![4]({ ok: true, value: 2 });

  await answer;
  expect(heard.mock.calls).toEqual([[1], [2]]);
});

it('takes an answer that came before the ask returned', async () => {
  const port: Pick<Port, 'ask'> = {
    ask: (_to, _name, _args, _progress, done) => {
      done({ ok: true, value: 'at once' });
      return () => {};
    },
  };

  await expect(_askOver(port, 'memos/memos', 'count', {})).resolves.toEqual({ ok: true, value: 'at once' });
});

it('leaves the ask when its signal aborts, rejecting with the reason, and not once it was answered', async () => {
  const { port, asked, left } = desk();
  const given = new AbortController();
  const answer = _askOver(port, 'memos/memos', 'import', {}, { signal: given.signal });
  const reason = new Error('the window closed');
  given.abort(reason);

  await expect(answer).rejects.toBe(reason);
  expect(left).toHaveBeenCalledOnce();

  const late = new AbortController();
  const done = _askOver(port, 'memos/memos', 'import', {}, { signal: late.signal });
  asked[1]![4]({ ok: true, value: 1 });
  await done;
  late.abort();
  expect(left).toHaveBeenCalledOnce();
});

it('asks nothing under a signal that has already aborted', async () => {
  const { port, asked } = desk();
  const reason = new Error('given up before');

  await expect(_askOver(port, 'memos/memos', 'import', {}, { signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
  expect(asked).toEqual([]);
});
