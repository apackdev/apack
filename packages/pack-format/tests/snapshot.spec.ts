import type { PackManifest } from '@apackdev/sdk/framework';
import { describe, expect, it } from 'vitest';
import { PACK_SNAPSHOT_FORMAT, snapshotFormatProblem, type PackSnapshot } from '../src/index.ts';
import { parseSnapshot } from '../src/read.ts';

const manifest: PackManifest = {
  id: 'fixture-pack',
  name: 'Fixture',
  version: '1.0.0',
  features: { memos: { description: 'Short notes' } },
  help: true,
  dsl: { rows: {} },
};
const { help: _help, dsl: _dsl, ...plain } = manifest;
const snapshot: PackSnapshot = {
  format: PACK_SNAPSHOT_FORMAT,
  sdkVersion: '0.4.0',
  help: [{ id: 'memos/start', title: 'Start', body: 'Details', features: ['memos'], order: 1 }],
  dslDefinitions: { rows: 'export interface Row {}' },
};

describe('the snapshot of a built pack', () => {
  it('is read as it was written, with or without what a pack may have', () => {
    expect(parseSnapshot(structuredClone(snapshot), manifest)).toEqual(snapshot);
    expect(parseSnapshot({ format: PACK_SNAPSHOT_FORMAT }, plain)).toEqual({ format: PACK_SNAPSHOT_FORMAT });
  });

  it.each<[string, unknown, string]>([
    ['nothing', null, 'snapshot.json: '],
    ['with a part it can not have', { ...snapshot, facades: {} }, '"facades"'],
    ['with help that is no text', { ...snapshot, help: [{ id: 'start', title: 'Start', body: 1 }] }, 'snapshot.json help.0.body: '],
    [
      'with help from outside its folder',
      { ...snapshot, help: [{ id: '../start', title: 'Start', body: '' }] },
      'snapshot.json help.0.id: ',
    ],
    ['without its help', { ...snapshot, help: undefined }, 'Its help articles are missing'],
    ['with an article twice', { ...snapshot, help: [...snapshot.help!, ...snapshot.help!] }, 'It has two help articles "memos/start"'],
    [
      'with help about something else',
      { ...snapshot, help: [{ ...snapshot.help![0], features: ['tasks'] }] },
      'Help article "memos/start" is about "tasks", which is no feature of the pack',
    ],
    ['without the types of a language', { ...snapshot, dslDefinitions: {} }, 'The types of the language "rows" are missing'],
    [
      'with the types of another',
      { ...snapshot, dslDefinitions: { ...snapshot.dslDefinitions, cells: '' } },
      'It has the types of a language "cells" its manifest says nothing of',
    ],
  ])('is refused %s', (_, raw, problem) => {
    expect(() => parseSnapshot(raw, manifest)).toThrow(problem);
  });

  it('is refused with help its manifest says nothing of', () => {
    expect(() => parseSnapshot({ format: 1, help: [] }, plain)).toThrow('It has help articles its manifest says nothing of');
  });
});

describe('the format of a build', () => {
  const older = (written: string, reads = PACK_SNAPSHOT_FORMAT) =>
    `it was built with an older version of apack (${written}), and this version reads format ${reads}. Install a newer version of the pack, or build it again.`;

  it('is this one, or it is said which it is, by whom it was written, and what to do', () => {
    expect(snapshotFormatProblem(snapshot)).toBeUndefined();
    expect(snapshotFormatProblem({ format: PACK_SNAPSHOT_FORMAT + 1, sdkVersion: '9.0.0' })).toBe(
      `it was built with a newer version of apack (format ${PACK_SNAPSHOT_FORMAT + 1}, SDK 9.0.0), and this version reads format ${PACK_SNAPSHOT_FORMAT}. Update apack to use it.`,
    );
    expect(snapshotFormatProblem({ format: 0 })).toBe(older('format 0'));
  });

  it.each([null, undefined, [], 'snapshot', 7, { format: 'one' }])('is none for %j', (raw) => {
    expect(snapshotFormatProblem(raw)).toBe(older('no format'));
  });

  it('can be asked for the format another app reads', () => {
    expect(snapshotFormatProblem(snapshot, PACK_SNAPSHOT_FORMAT + 1)).toBe(
      older(`format ${PACK_SNAPSHOT_FORMAT}, SDK 0.4.0`, PACK_SNAPSHOT_FORMAT + 1),
    );
    expect(snapshotFormatProblem({ format: 4 }, 4)).toBeUndefined();
  });
});
