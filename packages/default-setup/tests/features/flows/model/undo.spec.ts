import { expect, it } from 'vitest';
import { change, redo, undo, undoable, type Undoable } from '#features/flows/model/undo.ts';

const typed = (states: Undoable<string>, text: string, of?: string) => change(states, text, of);

it('goes back through every change and forward again', () => {
  const states = typed(typed(undoable('a'), 'b'), 'c');
  expect(undo(states).present).toBe('b');
  expect(undo(undo(undo(states))).present).toBe('a');
  expect(redo(redo(redo(undo(undo(states))))).present).toBe('c');
});

it('takes back what was typed in one field at once, and not what was typed in the next', () => {
  let states = undoable('');
  for (const text of ['H', 'Hi']) states = typed(states, text, 'label');
  for (const text of ['Hi!', 'Hi!!']) states = typed(states, text, 'description');
  expect(undo(states).present).toBe('Hi');
  expect(undo(undo(states)).present).toBe('');
});

it('starts a new change after going back, and then has nothing to redo', () => {
  let states = undo(typed(typed(undoable('a'), 'b', 'label'), 'c', 'other'));
  states = typed(states, 'd', 'label');
  expect(redo(states).present).toBe('d');
  expect(undo(states).present).toBe('b');
});

it('counts nothing as a change when nothing is different', () => {
  const states = undoable('a');
  expect(change(states, 'a')).toBe(states);
});
