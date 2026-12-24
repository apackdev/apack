// The names that all packs share: a pack that is on has each alone, and which of two that want one is refused goes by the
// order they are given in.
import { testPack, type TestPack } from '@apackdev/host/testing';
import { defineAction, defineStep, entity, object, relation, text } from '@apackdev/sdk/define';
import type { CatalogPack } from '@apackdev/sdk/framework';
import { describe, expect, it } from 'vitest';
import { claimProblems } from '../../src/packs/claims.ts';

const surface = { label: 'Memos', icon: 'StickyNote', page: './page.vue' } as const;
const Memo = entity({ title: text() });

const pack = (id: string, { features, ...rest }: Omit<TestPack, 'id'>, enabled = true): CatalogPack => ({
  manifest: testPack({ id, features, ...rest }).manifest,
  enabled,
});
const problemsOf = (...packs: CatalogPack[]) => Object.fromEntries(claimProblems(packs));

describe('a name that a pack before has', () => {
  it.each<[what: string, claim: Omit<TestPack, 'id'>, by?: 'pack']>([
    ['Entity type "Memo"', { features: { memos: { entities: { Memo } } } }],
    ['Relation kind "cites"', { features: { memos: { relations: { cites: relation() } } } }],
    ['Role "daily"', { features: { memos: { roles: ['daily'] } } }],
    ['Service "count"', { features: { memos: { services: { count: () => 1 } } } }],
    ['Flow event "memo.added"', { features: { memos: { flowEvents: { 'memo.added': object({ title: text() }) } } } }],
    ['Artifact "card"', { features: { memos: { artifacts: { card: { icon: 'StickyNote', fe: './card.vue' } } } } }],
    ['Block "choice"', { features: { memos: { blocks: { choice: { fe: './choice.vue' } } } } }],
    [
      'Reference type "memo"',
      {
        features: {
          memos: {
            references: {
              types: { memo: { category: 'memos', icon: 'StickyNote', svgElements: [] } },
              categories: { memos: { label: 'Memos', icon: 'StickyNote', useItems: './use-memos.ts' } },
            },
          },
        },
      },
    ],
    ['Designation "memos"', { features: { memos: { designation: 'memos' } } }],
    ['Entity destination "Memo"', { features: { memos: { surface: { ...surface, opens: ['Memo'] } } } }],
    ['Script language "memo"', { dsl: { memo: { entry: './src/defs/memo.ts' } } }, 'pack'],
    ['Text editor extension "highlight"', { textEditor: { memos: { extensions: { highlight: './src/highlight.ts' } } } }, 'pack'],
    ['App extension "welcome"', { appExtensions: { welcome: './src/welcome.vue' } }, 'pack'],
  ])('is refused, naming both: %s', (what, claim, by) => {
    const [first, second] = by === 'pack' ? ['"first"', '"second"'] : ['"first/memos"', '"second/memos"'];
    expect(problemsOf(pack('first', claim), pack('second', claim))).toEqual({
      second: `${what} is claimed by both ${first} and ${second}`,
    });
  });

  it('is refused for a rank index and the prefix of a short code too', () => {
    const ranked = (type: string) => ({
      features: {
        memos: {
          entities: { [type]: Memo },
          relations: { [`${type.toLowerCase()}_of`]: relation() },
          ranks: { newest: { types: [type], relations: [`${type.toLowerCase()}_of`] } },
        },
      },
    });
    expect(problemsOf(pack('first', ranked('Memo')), pack('second', ranked('Card')))).toEqual({
      second: 'Rank index "newest" is claimed by both "first/memos" and "second/memos"',
    });
    const numbered = (type: string) => ({ features: { memos: { entities: { [type]: entity({ title: text() }, { shortCode: 'MEM' }) } } } });
    expect(problemsOf(pack('first', numbered('Memo')), pack('second', numbered('Card')))).toEqual({
      second: 'Short code prefix "MEM" is claimed by both "first/memos" and "second/memos"',
    });
  });

  it('is nobody’s for a pack that is refused for another of its names', () => {
    const both = pack('second', { features: { memos: { entities: { Memo }, roles: ['daily'] } } });
    expect(
      problemsOf(
        pack('first', { features: { memos: { entities: { Memo } } } }),
        both,
        pack('third', { features: { memos: { roles: ['daily'] } } }),
      ),
    ).toEqual({
      second: 'Entity type "Memo" is claimed by both "first/memos" and "second/memos"',
    });
  });
});

it('claims nothing for a pack that is switched off', () => {
  const claim = { features: { memos: { designation: 'memos' } } };
  expect(problemsOf(pack('first', claim, false), pack('second', claim))).toEqual({});
  expect(problemsOf(pack('first', claim), pack('second', claim, false))).toEqual({});
});

it('has the app’s own names taken before any pack', () => {
  expect(problemsOf(pack('first', { features: { memos: { entities: { AppState: Memo } } } }))).toEqual({
    first: 'Entity type "AppState" is claimed by both apack and "first/memos"',
  });
});

it('lets packs share what each has under its own id: a feature, a step, a script, a setting, content', () => {
  const alike = (entityType: string): Omit<TestPack, 'id'> => ({
    features: {
      memos: {
        entities: { [entityType]: Memo },
        settings: { sort: text({ default: 'newest' }) },
        surface,
        views: { all: () => [] },
        commands: { add: () => null },
        steps: { stamp: defineStep({ label: 'Stamp', icon: 'Stamp', run: () => null }) },
      },
    },
    scripts: [defineAction({ id: 'stamp', label: 'Stamp', category: 'General', run: () => null })],
    content: { memos: { path: './src/memos', format: { format: 'json', entity: entityType, identity: ['title'] } } },
  });
  expect(problemsOf(pack('first', alike('Memo')), pack('second', alike('Card')))).toEqual({});
});
