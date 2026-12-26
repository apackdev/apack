import { defineAction, defineFeature, defineFlow, definePack, defineStep, entity, optional, relation, text } from '@apackdev/sdk/define';
import { describePack, type PackManifest } from '@apackdev/sdk/framework';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import { parseManifest } from '../src/index.ts';
import type { ManifestSchema } from '../src/manifest-schema.ts';

const manifest: PackManifest = describePack(
  definePack({
    id: 'fixture-pack',
    name: 'Fixture',
    hostVersion: '>=0.4.0',
    features: {
      memos: defineFeature({
        description: 'Short notes',
        entities: {
          Memo: entity(
            { title: text({ default: 'Untitled' }), body: optional(text()), mood: optional(text()) },
            {
              shortCode: 'MEM',
              indexed: ['title', ['mood', 'title']],
              search: { title: 2, body: 1 },
              substrings: ['body'],
              embed: { from: ['title', 'body'], chunk: 'paragraph', model: 'openai:text-embedding-3-small', dims: 256 },
            },
          ),
        },
        relations: { follows: relation({ acyclic: true, weighted: true }) },
        settings: { size: text({ default: 'small', label: 'Size', help: 'How large a memo is drawn' }) },
        settingsIcon: 'NotebookPen',
        commands: { add: ({ title }: { title: string }) => title },
        steps: {
          stamp: defineStep({ label: 'Stamp', icon: 'Stamp', params: { text: text() }, output: { on: text() }, run: () => ({ on: 'it' }) }),
        },
      }),
    },
    scripts: [defineAction({ id: 'greet', label: 'Greet', run: () => 'Hello' })],
    flows: [defineFlow({ id: 'start', label: 'Start', triggers: [{ id: 'opened', on: { event: 'app.started' }, steps: [] }] })],
  }),
  { version: '1.2.0' },
);
/** The manifest as its file has it, with other things in it */
const written = (changes: object): unknown => JSON.parse(JSON.stringify({ ...manifest, ...changes }));

/** The manifest with its entity changed */
const withMemo = (changes: object): unknown => {
  const memos = manifest.features!.memos!;
  return written({ features: { memos: { ...memos, entities: { Memo: { ...memos.entities!.Memo, ...changes } } } } });
};

/** A type part for part, whatever it was put together from */
type Plain<T> = { readonly [K in keyof T]: Plain<T[K]> };

describe('the manifest of a built pack', () => {
  it('has every part the SDK writes, and no other', () => {
    expectTypeOf<Plain<z.output<typeof ManifestSchema>>>().toEqualTypeOf<Plain<PackManifest>>();
  });

  it('is read as it was written', () => {
    expect(parseManifest(written({}))).toEqual(JSON.parse(JSON.stringify(manifest)));
  });

  it.each<[string, unknown, string]>([
    ['nothing', undefined, 'apack.json: '],
    ['without what every pack has', written({ name: undefined }), 'apack.json name: '],
    ['with a part no pack has', written({ dependencies: {} }), '"dependencies"'],
    ['with a value of another kind', written({ features: { memos: { description: 7 } } }), 'apack.json features.memos.description: '],
    [
      'with a choice there is not',
      written({ scripts: [{ ...manifest.scripts![0], kind: 'macro' }] }),
      'apack.json scripts.0.kind: Invalid option: expected one of "action" | "prompt", received "macro"',
    ],
    [
      'with rows found by the answers of a model that only talks',
      withMemo({ embed: { from: ['title'], model: 'anthropic:claude-opus-5-6', dims: 256 } }),
      'apack.json features.memos.entities.Memo.embed.model: Must be a model that embeds',
    ],
    ['with a word that counts for nothing in a search', withMemo({ search: { title: 0 } }), 'features.memos.entities.Memo.search.title: '],
    ['with a version that is none', written({ version: 'v1.2' }), 'Its version "v1.2" isn\'t one'],
    ['with a version written otherwise', written({ version: ' 1.2.0' }), 'Its version " 1.2.0" isn\'t one'],
    ['for hosts nobody can tell', written({ hostVersion: 'recent' }), 'Its hostVersion "recent" is no range of versions'],
    ['with a name no pack may have', written({ id: 'host' }), 'The pack "host" is the app itself'],
  ])('is refused %s', (_, raw, problem) => {
    expect(() => parseManifest(raw)).toThrow(problem);
  });

  it('says everything that is wrong with it at once', () => {
    expect(() => parseManifest(written({ version: '1', hostVersion: 'recent', id: 'Fixture' }))).toThrow(
      'Its version "1" isn\'t one, as 1.2.0 is; Its hostVersion "recent" is no range of versions, as >=1.2.0 is; '
        + 'The pack "Fixture" has to be named in small letters, digits and dashes, a letter first',
    );
  });
});
