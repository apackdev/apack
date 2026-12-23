// What the palette lists: with nothing typed what can be done from here, with a text what was found, and one kind alone.
import { expect, it } from 'vitest';
import type { PaletteEntry, SearchHit } from '@apackdev/sdk/define';
import type { WindowAttention } from '../../../../../src/features/application/fe/attention.ts';
import { commandsOf } from '../../../../../src/features/application/fe/palette/commands.ts';
import {
  COMMANDS,
  paletteGroups,
  searched,
  type PaletteContents,
  type PaletteGroup,
} from '../../../../../src/features/application/fe/palette/groups.ts';
import type { SearchSource, SourceAnswer } from '../../../../../src/features/application/fe/palette/search.ts';

const entry = (title: string, more: Partial<PaletteEntry> = {}): PaletteEntry => ({ id: title, title, event: { type: title }, ...more });
const SURFACES = [
  { ref: 'core/pages', label: 'Pages', palette: [entry('New page')] },
  { ref: 'core/code', label: 'Code', palette: [entry('Save'), entry('New terminal', { shortcut: 'ctrl+shift+`' })] },
  { ref: 'core/browser', label: 'Browser', palette: [entry('New tab')] },
];
const PAGES: SearchSource = { ref: 'core/pages', label: 'Pages' };
const FILES: SearchSource = { ref: 'core/code', label: 'Files' };

const attention = (title: string, detail?: string): WindowAttention => ({
  id: title,
  key: `core/threads/${title}`,
  from: 'core/threads',
  reason: 'question',
  title,
  detail,
  since: 0,
  open: { type: 'SHOW' },
});
const answer = (source: SearchSource, ...titles: string[]): SourceAnswer => ({
  source,
  text: '',
  isLooking: false,
  hits: titles.map((title): SearchHit => ({ id: title, title, open: { type: 'SHOW' } })),
});

const list = ({ uses = {}, ...contents }: Partial<PaletteContents> & { uses?: Record<string, number> } = {}) =>
  paletteGroups({
    text: '',
    commands: commandsOf(SURFACES, {}),
    surfaces: SURFACES,
    open: 'core/code',
    attention: [],
    answers: [],
    weight: (key) => uses[key] ?? 0,
    ...contents,
  });
const written = (groups: readonly PaletteGroup[]) =>
  Object.fromEntries(groups.map(({ label, rows }) => [label, rows.map(({ title, detail }) => (detail ? `${title} (${detail})` : title))]));

it('lists with nothing typed what is used most, what needs the person, and everything else once, the open surface first', () => {
  const groups = list({
    uses: { 'core/browser': 2, 'core/code/Save': 3, 'core/pages/New page': 1 },
    attention: [attention('THR-1', 'Which branch?')],
  });
  expect(Object.entries(written(groups))).toEqual([
    ['Recent', ['Save (Code)', 'Go to Browser', 'New page (Pages)']],
    ['Needs you', ['THR-1 (Has a question: Which branch?)']],
    ['Code', ['New terminal']],
    ['Browser', ['New tab']],
    ['Surfaces', ['Go to Pages', 'Go to Code']],
  ]);
});

it('has no more than a few recent ones, and not the surface that is open', () => {
  const uses = Object.fromEntries(
    [...SURFACES.map(({ ref }) => ref), ...commandsOf(SURFACES, {}).map(({ key }) => key)].map((key) => [key, 1]),
  );
  const recent = list({ uses })[0]!;
  expect(recent.label).toBe('Recent');
  expect(recent.rows).toHaveLength(5);
  expect(list({ uses: { 'core/code': 9 } })[0]!.label).toBe('Code');
});

it('finds by name what can be done, what needs the person and what the features found, the open surface first', () => {
  const groups = list({
    text: 'new',
    attention: [attention('THR-1', 'A new branch?'), attention('THR-2')],
    answers: [answer(PAGES, 'News'), answer(FILES, 'new.ts')],
  });
  expect(Object.entries(written(groups))).toEqual([
    ['Commands', ['New terminal (Code)', 'New page (Pages)', 'New tab (Browser)']],
    ['Needs you', ['THR-1 (Has a question: A new branch?)']],
    ['Files', ['new.ts']],
    ['Pages', ['News']],
  ]);
});

it('finds what needs the person by why it does too', () => {
  const both = [attention('THR-1', 'Which branch?'), { ...attention('THR-2'), reason: 'permission' } as const];
  expect(written(list({ text: 'permission', attention: both }))).toEqual({ 'Needs you': ['THR-2 (Needs permission)'] });
});

it('goes to a surface by its name before anything that is only of it', () => {
  expect(written(list({ text: 'browser' }))).toEqual({ Commands: ['Go to Browser', 'New tab (Browser)'] });
  expect(written(list({ text: 'go to p' }))).toEqual({ Commands: ['Go to Pages'] });
});

it('puts the one used more first among those that answer the text as well', () => {
  expect(written(list({ text: 'new', uses: { 'core/browser/New tab': 1 } })).Commands![0]).toBe('New tab (Browser)');
});

it('lists a few of each kind, and the rest of one once it is narrowed to that', () => {
  const hits = ['1', '2', '3', '4', '5', '6', '7'];
  const [few] = list({ text: 'x', answers: [answer(PAGES, ...hits)] });
  expect(few!.rows.map(({ title }) => title)).toEqual(['1', '2', '3', '4', '5', 'More in Pages']);
  expect(few!.rows.at(-1)!.choice).toEqual({ kind: 'more', within: PAGES });
  expect(written(list({ text: 'x', answers: [answer(PAGES, ...hits.slice(0, 5))] }))).toEqual({ Pages: ['1', '2', '3', '4', '5'] });

  expect(written(list({ text: 'x', within: PAGES, answers: [answer(PAGES, ...hits)] }))).toEqual({ Pages: hits });
  // With nothing typed too, which is what was used last
  expect(written(list({ within: PAGES, answers: [answer(PAGES, 'Yesterday')] }))).toEqual({ Pages: ['Yesterday'] });
});

it('lists only what can be done once it is narrowed to that', () => {
  const some = { within: COMMANDS, attention: [attention('New')], uses: { 'core/code/Save': 1 } };
  expect(Object.keys(written(list(some)))).toEqual(['Recent', 'Code', 'Pages', 'Browser', 'Surfaces']);
  expect(written(list({ ...some, text: 'new' }))).toEqual({
    Commands: ['New terminal (Code)', 'New page (Pages)', 'New tab (Browser)'],
  });
});

it('leaves out a command that lasts as long as its keys are held', () => {
  const commands = commandsOf([{ ref: 'core/threads', label: 'Threads', palette: [entry('Dictate', { released: { type: 'STOP' } })] }], {});
  expect(list({ commands, surfaces: [] })).toEqual([]);
});

it('asks every feature for a text, the one it is narrowed to always, and none with nothing typed', () => {
  const asked = (query: { text: string; within?: SearchSource }) => searched([PAGES, FILES], query).sources;
  expect(asked({ text: 'x' })).toEqual([PAGES, FILES]);
  expect(asked({ text: '' })).toEqual([]);
  expect(asked({ text: '', within: FILES })).toEqual([FILES]);
  expect(asked({ text: 'x', within: COMMANDS })).toEqual([]);
});
