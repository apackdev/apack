// What a feature says to the database, and what that answers.
import { expect, it } from 'vitest';
import { create, query, transact, update, write } from '#generated/ears.ts';

it('writes rows, and finds them again', () => {
  const milk = create('Scribble', { title: 'Milk', body: 'Two litres' }).id();
  const bread = create('Scribble', { title: 'Bread' }).row();
  expect(bread).toMatchObject({ title: 'Bread', body: '' });

  update(milk, { title: 'Oat milk' });
  expect(query.ids(milk).pickOne()).toMatchObject({ title: 'Oat milk', body: 'Two litres' });

  expect(query('Scribble').where('title', 'Bread').ids()).toEqual([bread.id]);
  expect(query('Scribble').orderBy('title', 'desc').limit(1).pick(['title'])).toMatchObject([{ id: milk, title: 'Oat milk' }]);
  expect(query('Scribble').search('litres').ids()).toEqual([milk]);

  write(bread.id).destroy();
  expect(query('Scribble').count()).toBe(1);
});

it('keeps nothing of a unit that throws', () => {
  const writeBoth = () =>
    transact(() => {
      create('Scribble', { title: 'Milk' });
      throw new Error('No bread');
    });
  expect(writeBoth).toThrow('No bread');
  expect(query('Scribble').count()).toBe(0);
});
