// What a feature says to the database, and what that answers.
import { expect, it } from 'vitest';
import { create, destroy, get, query, transact, update } from '#generated/ears.ts';

it('writes rows, and finds them again', () => {
  const milk = create('Scribble', { title: 'Milk', body: 'Two litres' });
  const bread = create('Scribble', { title: 'Bread' });
  expect(get(bread)).toMatchObject({ title: 'Bread', body: '' });

  update(milk, { title: 'Oat milk' });
  expect(query.ids(milk).first()).toMatchObject({ title: 'Oat milk', body: 'Two litres' });

  expect(query.of('Scribble').where('title', 'Bread').ids()).toEqual([bread]);
  expect(query.of('Scribble').orderBy('title', 'desc').limit(1).all(['title'])).toMatchObject([{ id: milk, title: 'Oat milk' }]);
  expect(query.of('Scribble').search('litres').ids()).toEqual([milk]);

  destroy(bread);
  expect(query.of('Scribble').count()).toBe(1);
});

it('keeps nothing of a unit that throws', () => {
  const writeBoth = () =>
    transact(() => {
      create('Scribble', { title: 'Milk' });
      throw new Error('No bread');
    });
  expect(writeBoth).toThrow('No bread');
  expect(query.of('Scribble').count()).toBe(0);
});
