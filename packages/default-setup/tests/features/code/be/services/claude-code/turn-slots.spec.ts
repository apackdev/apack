import { expect, it, vi } from 'vitest';
import { createTurnSlots } from '#features/code/be/services/claude-code/turn-slots.ts';

const slots = () => {
  const end = vi.fn();
  return { end, turns: createTurnSlots<string>(end) };
};

it('has one turn a thread, from its claim to its release', () => {
  const { turns } = slots();
  const claim = turns.claimTurn('a')!;

  expect(turns.claimTurn('a'), 'refused while the turn is starting').toBeUndefined();
  expect(turns.hasTurn('a')).toBe(true);
  expect(turns.getHandle('a')).toBeUndefined();
  expect(turns.storeHandle(claim, 'process')).toBe(true);
  expect(turns.claimTurn('a'), 'and while it is running').toBeUndefined();
  expect(turns.getHandle('a')).toBe('process');
  expect(turns.claimTurn('b'), 'another thread is not held by it').toBeDefined();

  turns.releaseTurn(claim);
  expect(turns.hasTurn('a')).toBe(false);
  expect(turns.claimTurn('a')).toBeDefined();
});

it('ends a running turn once, with its thread already given back', () => {
  const seen: boolean[] = [];
  const turns = createTurnSlots<string>(() => {
    seen.push(turns.hasTurn('a'));
  });
  turns.storeHandle(turns.claimTurn('a')!, 'process');

  turns.endTurn('a');
  turns.endTurn('a');

  expect(seen).toEqual([false]);
});

it('ends a turn that was ended while it was starting when its process comes, and not the turn that followed', () => {
  const { turns, end } = slots();
  const first = turns.claimTurn('a')!;
  turns.endTurn('a');
  const second = turns.claimTurn('a')!;
  turns.storeHandle(second, 'second process');

  expect(turns.storeHandle(first, 'first process')).toBe(false);

  expect(end.mock.calls).toEqual([['first process']]);
  expect([turns.holdsTurn(first), turns.holdsTurn(second)]).toEqual([false, true]);
  turns.releaseTurn(first);
  expect(turns.getHandle('a'), 'a turn that is over gives back nothing but its own').toBe('second process');
});

it('lets go of every thread, and gives the handles there were', () => {
  const { turns, end } = slots();
  turns.storeHandle(turns.claimTurn('a')!, 'process');
  turns.claimTurn('b');

  expect(turns.takeAll()).toEqual(['process']);
  expect([turns.hasTurn('a'), turns.hasTurn('b')]).toEqual([false, false]);
  expect(end).not.toHaveBeenCalled();
});
