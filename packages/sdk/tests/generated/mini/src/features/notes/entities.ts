import {
  bool,
  choice,
  entity,
  id,
  json,
  nullable,
  number,
  optional,
  relation,
  text,
  type RowOf,
} from '../../../../../../src/define/index.ts';

export const Note = entity(
  {
    /** What the list shows it as */
    title: text(),
    status: choice({ options: ['open', 'done'], default: 'open' }),
    pinned: optional(bool()),
    position: number({ default: 0 }),
    parent: optional(id('Note')),
    icon: nullable(text(), { default: null }),
    meta: json<{ model?: string }>({ default: {} }),
  },
  { indexed: ['pinned'], search: { title: 3 }, shortCode: 'NTE' },
);
export type Note = RowOf<typeof Note>;

export const relations = { mentions: relation(), follows: relation({ weighted: true }) };
export const roles = ['daily'] as const;
export const ranks = { linked: { types: ['Note'], relations: ['follows'] } };
