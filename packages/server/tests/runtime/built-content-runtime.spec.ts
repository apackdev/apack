// The content runtime the shipped pack is built with (dist/build/content-runtime.mjs), loaded into a bare SDK test
// runtime as a dependent pack's tests load it: a Note written through it gets default-setup's rows.
import { type EARS } from '@elmdb/ears';
import { createFormatApplier } from '@apackdev/sdk/content';
import { boundEars as ears, findRelations } from '@apackdev/sdk/ears';
import type { ContentRuntime, PackManifest } from '@apackdev/sdk/framework';
import { registerContentRuntime, resetTestData, startTestRuntime } from '@apackdev/sdk/testing';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DEFAULT_SETUP = path.resolve(import.meta.dirname, '../../../default-setup');
const FACET = path.join(DEFAULT_SETUP, 'dist', 'build', 'content-runtime.mjs');

describe("a built pack's content runtime", () => {
  let dir: string;
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'content-runtime-'));
    process.env.APACK_ENV ??= 'test';
    process.env.APACK_USER_DATA_DIR ??= dir;
    startTestRuntime();
    const { contentRuntime } = (await import(pathToFileURL(FACET).href)) as { contentRuntime: ContentRuntime };
    registerContentRuntime(contentRuntime);
    resetTestData();
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("registers the pack's repositories and content writers, so applying goes through them", async () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(DEFAULT_SETUP, 'apack.json'), 'utf-8')) as PackManifest;
    const compiled = path.join(dir, 'compiled');
    fs.mkdirSync(compiled);
    fs.writeFileSync(path.join(compiled, 'content.json'), JSON.stringify({ version: 1, packId: 'default-setup', entries: [] }));
    fs.writeFileSync(
      path.join(compiled, 'notes.content.json'),
      JSON.stringify({
        records: [
          { entity: 'Note', title: 'Intro', content: 'See the [plan](apack-ref://note/Note-plan-target).\n', contentHash: 'h-intro' },
          {
            entity: 'Note',
            title: 'Plan',
            type: 'tasklist',
            content: 'Steps.\n',
            contentHash: 'h-plan',
            children: [{ entity: 'Note', title: 'first', type: 'task', content: 'Do it.\n', contentHash: 'h-first' }],
          },
        ],
      }),
    );

    const format = manifest.content!.formats!.notes;
    const counts = createFormatApplier({
      key: 'notes',
      entities: ['Note'],
      identity: format.identity,
      relKind: format.tree?.relKind,
    }).apply({ compiledDir: compiled, log: () => {} });
    expect(counts).toEqual({ created: 3, updated: 0, skipped: 0 });

    const notes = ears().query('Note').where('title', 'Intro').pickAll() as Array<Record<string, unknown> & { id: EARS.EntityId }>;
    // What noteCommands writes and a bare record doesn't carry: the note went through default-setup's hooks
    expect(notes[0]).toMatchObject({ hideCompletedChildren: false, lastSeen: 0 });
    // A note's references index the notes its links name that exist; this one names a note there is none of
    expect(findRelations({ source: notes[0].id, kind: 'references' })).toEqual([]);
    const [plan] = ears().query('Note').where('title', 'Plan').pickAll() as Array<Record<string, unknown> & { id: EARS.EntityId }>;
    expect(findRelations({ source: plan.id, kind: 'contains' })).toHaveLength(1);
  });
});
