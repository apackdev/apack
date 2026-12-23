// The pack's backend stopping is not the process ending: a reload replaces the pack's code in a process that
// goes on, and whatever the old code had started is then held by nothing. What it started is ended here.
import { afterEach, expect, it, vi } from 'vitest';
import { onShutdown } from '#features/hooks.ts';
import * as claudeTurns from '#features/code/be/services/claude-code/handle-store.ts';
import * as codexTurns from '#features/code/be/services/codex/handle-store.ts';
import { CodexAppServer } from '#features/code/be/services/codex/app-server.ts';
import type { QueryHandle } from '#features/code/be/services/claude-code/query.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

const runningClaudeTurn = (threadId: string, kill: () => void) =>
  claudeTurns.storeHandle(claudeTurns.claimTurn(threadId)!, { kill } as unknown as QueryHandle);

it('ends every Claude turn under way, and no longer holds it', () => {
  const kills = { first: vi.fn(), second: vi.fn() };
  runningClaudeTurn('thread-1', kills.first);
  runningClaudeTurn('thread-2', kills.second);

  onShutdown();

  expect([kills.first.mock.calls.length, kills.second.mock.calls.length]).toEqual([1, 1]);
  expect([claudeTurns.hasTurn('thread-1'), claudeTurns.hasTurn('thread-2')]).toEqual([false, false]);
});

it('ends the other turns when one of them cannot be ended', () => {
  const kill = vi.fn();
  runningClaudeTurn('thread-1', () => {
    throw new Error('already gone');
  });
  runningClaudeTurn('thread-2', kill);

  onShutdown();

  expect(kill).toHaveBeenCalledOnce();
});

it('ends a Claude turn that was only being started, as soon as its process is', () => {
  const kill = vi.fn();
  const starting = claudeTurns.claimTurn('thread-1')!;

  onShutdown();

  expect(claudeTurns.storeHandle(starting, { kill } as unknown as QueryHandle)).toBe(false);
  expect(kill).toHaveBeenCalledOnce();
});

it('stops the Codex app server, which every Codex turn runs in, and holds none of its turns', () => {
  const stop = vi.spyOn(CodexAppServer.prototype, 'stop').mockResolvedValue();
  codexTurns.storeHandle(codexTurns.claimTurn('thread-1')!, { codexThreadId: 'c-1', turnId: 't-1', abort: async () => {} });

  onShutdown();

  expect(stop).toHaveBeenCalledOnce();
  expect(codexTurns.hasTurn('thread-1')).toBe(false);
});
