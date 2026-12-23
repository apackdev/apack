// The Packs surface: it shows the packs as the backend lists them, and what came of each operation it was asked for.
import { expect, it } from 'vitest';
import packsMachine from '../../../../src/features/packs/fe/machine.ts';
import { startHostSurface } from '../../host-surface.ts';

const start = () => startHostSurface('host/packs', packsMachine);
const list = (packs: unknown[] = [], appPackSources: unknown[] = []) => ({ packs, appPackSources, appPackSourceProblems: [] });
const refused = (message: string) => ({ ok: false, failure: { kind: 'refused', message } }) as const;
const source = { id: 'default-pack', name: 'Default', version: '1.0.0', sourceRevision: 'a'.repeat(64) };

it('shows the packs that are installed, and apart from them those the app could install', () => {
  using packs = start();
  packs.show('host/packs list', list([{ id: 'memo-pack', name: 'Memos' }], [source]));
  expect(packs.data()).toMatchObject({ packs: [{ id: 'memo-pack', name: 'Memos' }], appPackSources: [source] });
  packs.show('host/packs list', list());
  expect(packs.data()).toMatchObject({ packs: [], appPackSources: [] });
});

it('installs, replaces or restores one pack at a time', async () => {
  using packs = start();
  packs.send({ type: 'UI.INSTALL', packSlug: 'owner/first', sourceKind: 'github' });
  // Asked again before the first is done, whichever way
  packs.send({ type: 'UI.INSTALL', packSlug: 'owner/second', sourceKind: 'github' });
  packs.send({ type: 'UI.REPLACE', packId: 'first', packSlug: '/fork', sourceKind: 'local' });
  packs.send({ type: 'UI.RESTORE', packId: source.id, sourceRevision: source.sourceRevision });
  expect(packs.asked.map(({ ask, args }) => [ask, args])).toEqual([
    ['host/packs install', { packSlug: 'owner/first', sourceKind: 'github' }],
  ]);
  expect(packs.data().installing).toBe('owner/first');

  await packs.asked[0]!.answer({ ok: true, value: { packId: 'first', version: '1.0.0' } });
  expect(packs.data()).toMatchObject({ installing: null, error: null });
  packs.send({ type: 'UI.RESTORE', packId: source.id, sourceRevision: source.sourceRevision });
  await packs.asked[1]!.answer({ ok: true, value: { packId: source.id, version: source.version } });
  packs.send({ type: 'UI.REPLACE', packId: source.id, packSlug: '/fork', sourceKind: 'local' });
  expect(packs.asked.slice(1).map(({ ask, args }) => [ask, args])).toEqual([
    ['host/packs restore', { packId: source.id, sourceRevision: source.sourceRevision }],
    ['host/packs replace', { packId: source.id, packSlug: '/fork', sourceKind: 'local' }],
  ]);
});

it('updates one pack at a time, from wherever its updates come', () => {
  using packs = start();
  packs.send({ type: 'UI.UPDATE', packId: 'pack-a' });
  packs.send({ type: 'UI.UPDATE', packId: 'pack-b' });
  packs.send({ type: 'UI.UPDATE_APP', packId: 'pack-c', sourceRevision: 'b'.repeat(64) });
  expect(packs.asked.map(({ ask, args }) => [ask, args])).toEqual([['host/packs update', { packId: 'pack-a' }]]);
  expect(packs.data().updatingPackId).toBe('pack-a');
});

it('keeps why an operation was refused in view as the packs are listed again, until the next', async () => {
  using packs = start();
  packs.send({ type: 'UI.UPDATE_APP', packId: 'default-pack', sourceRevision: source.sourceRevision });
  await packs.asked[0]!.answer(refused('The version of "Default" the app ships changed; refresh and try again'));
  packs.show('host/packs list', list());
  expect(packs.data()).toMatchObject({
    error: 'The version of "Default" the app ships changed; refresh and try again',
    updatingPackId: null,
  });
  packs.send({ type: 'UI.INSTALL', packSlug: 'owner/first' });
  expect(packs.data().error).toBeNull();
});

it('turns several packs on or off at once, and says of each what went wrong', async () => {
  using packs = start();
  packs.send({ type: 'UI.TOGGLE_ENABLED', packId: 'a' });
  packs.send({ type: 'UI.TOGGLE_ENABLED', packId: 'b' });
  expect(packs.asked.map(({ args }) => args)).toEqual([{ packId: 'a' }, { packId: 'b' }]);
  await packs.asked[1]!.answer(refused('b was enabled but its actions could not be written'));
  expect(packs.data().error).toBe('b was enabled but its actions could not be written');
});

it('asks before a pack is taken off, and is done asking once it is', async () => {
  using packs = start();
  packs.send({ type: 'UI.CONFIRM_UNINSTALL', packId: 'memo-pack' });
  packs.send({ type: 'UI.CANCEL_UNINSTALL' });
  expect(packs.data().confirmingUninstall).toBeNull();
  packs.send({ type: 'UI.CONFIRM_UNINSTALL', packId: 'memo-pack' });
  expect(packs.asked).toEqual([]);
  packs.send({ type: 'UI.UNINSTALL', packId: 'memo-pack' });
  expect(packs.asked[0]).toMatchObject({ ask: 'host/packs uninstall', args: { packId: 'memo-pack' } });
  await packs.asked[0]!.answer({ ok: true, value: undefined });
  expect(packs.data().confirmingUninstall).toBeNull();
});

it('installs what a link asked for only once the user agrees, and never over another install', async () => {
  using packs = start();
  const request = { packSlug: 'owner/linked', sourceKind: 'github' } as const;
  packs.send({ type: 'UI.REVIEW_INSTALL', request });
  // A second link can't change what the user is about to agree to
  packs.send({ type: 'UI.REVIEW_INSTALL', request: { ...request, packSlug: 'owner/other' } });
  expect(packs.data().reviewingInstall).toEqual(request);
  expect(packs.asked).toEqual([]);
  packs.send({ type: 'UI.CONFIRM_INSTALL' });
  expect(packs.asked.map(({ ask, args }) => [ask, args])).toEqual([['host/packs install', request]]);

  packs.send({ type: 'UI.REVIEW_INSTALL', request: { ...request, packSlug: 'owner/other' } });
  packs.send({ type: 'UI.CONFIRM_INSTALL' });
  expect(packs.asked).toHaveLength(1);
  expect(packs.data()).toMatchObject({ reviewingInstall: null, error: expect.stringContaining('owner/other was not installed') });
});

it('resolves what a pack offers of its content, one item at a time', () => {
  using packs = start();
  packs.send({ type: 'UI.RESTORE_CONTENT', packId: 'memo-pack', key: 'notes/a' });
  packs.send({ type: 'UI.DISMISS_OFFER', packId: 'memo-pack', key: 'notes/b' });
  packs.send({ type: 'UI.DELETE_CONTENT', packId: 'memo-pack', key: 'notes/c' });
  expect(packs.asked.map(({ ask, args }) => [ask, args])).toEqual([
    ['host/packs restoreContentItem', { packId: 'memo-pack', key: 'notes/a' }],
    ['host/packs dismissContentOffer', { packId: 'memo-pack', key: 'notes/b' }],
    ['host/packs deleteContentItem', { packId: 'memo-pack', key: 'notes/c' }],
  ]);
});
