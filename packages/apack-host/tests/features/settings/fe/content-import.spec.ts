// Importing a pack's content into another, as Settings walks the user through it: what a folder holds, what to take, and
// what came of it.
import { expect, it } from 'vitest';
import { startSettings } from './settings-surface.ts';

const preview = {
  content: {
    notes: [
      { key: 'a', label: 'A' },
      { key: 'b', label: 'B' },
    ],
    flows: [{ key: 'f', label: 'F' }],
    prompts: [],
  },
};

/** The surface once the user chose a folder and was shown what is in it */
async function shownPreview() {
  const settings = startSettings();
  settings.send({ type: 'PACK_CONTENT.PREVIEW', directory: '/packs/one' });
  await settings.asked[0]!.answer({ ok: true, value: preview });
  return settings;
}

it('imports what is ticked: all of a kind, some of it, or none', async () => {
  using settings = await shownPreview();
  expect(settings.data().packContentImport).toMatchObject({
    status: 'selecting',
    selection: { notes: ['a', 'b'], flows: ['f'], prompts: [] },
  });
  settings.send({ type: 'PACK_CONTENT.TOGGLE_ITEM', key: 'notes', item: 'a' });
  settings.send({ type: 'PACK_CONTENT.TOGGLE_RESTART_BRAIN' });
  settings.send({ type: 'PACK_CONTENT.CONFIRM_IMPORT' });
  expect(settings.data().packContentImport.status).toBe('importing');
  expect(settings.asked[1]).toMatchObject({
    ask: 'host/packs importContent',
    args: {
      directory: '/packs/one',
      include: { notes: ['b'], flows: null, prompts: [] },
      mode: 'replace-on-collision',
      restartBrain: true,
    },
  });
  const result = { notes: { created: 1, updated: 0, skipped: 0 } };
  await settings.asked[1]!.answer({ ok: true, value: { result, errors: ['flows: F has no steps'] } });
  expect(settings.data().packContentImport).toMatchObject({ status: 'success', result, errors: ['flows: F has no steps'] });
});

it('says why a folder could not be read, and why an import failed', async () => {
  using settings = startSettings();
  settings.send({ type: 'PACK_CONTENT.PREVIEW', directory: '/nowhere' });
  await settings.asked[0]!.answer({ ok: false, failure: { kind: 'failed', message: 'No pack is there' } });
  expect(settings.data().packContentImport).toMatchObject({ status: 'error', error: 'No pack is there' });

  using other = await shownPreview();
  other.send({ type: 'PACK_CONTENT.CONFIRM_IMPORT' });
  await other.asked[1]!.answer({ ok: false, failure: { kind: 'failed', message: 'disk full' } });
  expect(other.data().packContentImport).toMatchObject({ status: 'error', error: 'disk full' });
});

it('shows what is in the folder chosen last, and nothing once the user backs out', async () => {
  using settings = startSettings();
  settings.send({ type: 'PACK_CONTENT.PREVIEW', directory: '/first' });
  settings.send({ type: 'PACK_CONTENT.PREVIEW', directory: '/second' });
  expect(settings.asked.map(({ args, left }) => [args, left])).toEqual([
    [{ directory: '/first' }, true],
    [{ directory: '/second' }, false],
  ]);
  settings.send({ type: 'PACK_CONTENT.CANCEL' });
  expect(settings.asked[1]!.left).toBe(true);
  expect(settings.data().packContentImport).toMatchObject({ status: 'idle', directory: null, preview: null });
});
