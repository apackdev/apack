import { expect, it } from 'vitest';
import { startSettings } from './settings-surface.ts';

it('opens Help independently of settings loading', () => {
  using settings = startSettings();
  settings.send({ type: 'HELP.OPEN', target: { packId: 'pack', articleId: 'start' } });
  expect(settings.data()).toMatchObject({ page: 'help', help: { target: { packId: 'pack', articleId: 'start' } } });
});

it('preserves an unavailable article as the packs it is followed from change', () => {
  using settings = startSettings();
  settings.send({ type: 'HELP.OPEN', target: { packId: 'pack', articleId: 'start' } });
  expect(settings.data().help.catalog).toBeUndefined();
  settings.show('host/help catalog', { articles: [], problems: [] });
  expect(settings.data().help).toMatchObject({ target: { packId: 'pack', articleId: 'start' }, catalog: { articles: [] } });
});

it('keeps the guides it has when they can’t be read again, and says why until they are', () => {
  using settings = startSettings();
  settings.show('host/help catalog', { articles: [], problems: [] });
  settings.refuse('host/help catalog', 'The list is broken');
  expect(settings.data().help).toMatchObject({ catalog: { articles: [] }, problem: 'The list is broken' });
  settings.show('host/help catalog', { articles: [], problems: [] });
  expect(settings.data().help.problem).toBeUndefined();
});

it('keeps feature filters while searching and restores the search after reading an article', () => {
  using settings = startSettings();
  settings.send({ type: 'HELP.OPEN', target: { packId: 'pack', featureId: 'code' } });
  settings.send({ type: 'HELP.SEARCH', query: 'permissions' });
  settings.send({ type: 'HELP.READ', packId: 'pack', articleId: 'token' });
  expect(settings.data().help.target.featureId).toBe('code');
  settings.send({ type: 'HELP.BACK' });
  expect(settings.data().help).toMatchObject({ target: { packId: 'pack', featureId: 'code' }, query: 'permissions', history: [] });
  settings.send({ type: 'HELP.OPEN', target: {} });
  expect(settings.data().help).toMatchObject({ target: {}, query: '', history: [] });
});
