// Which files are found for what was typed, in which order, and what of them is marked
import { expect, it } from 'vitest';
import type { Mark } from '@apackdev/sdk/define';
import { rankFiles } from '#features/code/be/found-files.ts';

const FILES = [
  'README.md',
  'src/app.ts',
  'src/code/fe/state.spec.ts',
  'src/code/fe/state.ts',
  'src/code/fe/openFile.ts',
  'src/state/index.ts',
  'src/threads/fe/interstate.ts',
  'src/threads/fe/state.ts',
  'docs/the state of things.md',
];

const search = (text: string, { limit = 20, opened = [] as string[], files = FILES } = {}) => rankFiles(files, { text, limit, opened });
const found = (text: string, options?: Parameters<typeof search>[1]) => search(text, options).map(({ path }) => path);

/** A text with what is marked in it between brackets */
const marked = (text: string, marks: readonly Mark[]) =>
  marks.reduceRight((whole, [from, to]) => `${whole.slice(0, from)}[${whole.slice(from, to)}]${whole.slice(to)}`, text);
const shown = (text: string, file: string) => {
  const { folder, folderMarks, name, nameMarks } = search(text, { files: [file] })[0]!;
  return [marked(folder, folderMarks), marked(name, nameMarks)];
};

it('finds what is named so before what only has it in its name, and that before its folders', () => {
  expect(found('state')).toEqual([
    'src/code/fe/state.ts',
    'src/threads/fe/state.ts',
    'src/code/fe/state.spec.ts',
    'docs/the state of things.md',
    'src/threads/fe/interstate.ts',
    'src/state/index.ts',
  ]);
  expect(found('state.ts').slice(0, 2)).toEqual(['src/code/fe/state.ts', 'src/threads/fe/state.ts']);
});

it('has one named so whatever it ends in, before a name that goes on', () => {
  const files = ['app/state.spec.ts', 'app/stateful.ts', 'somewhere/further/down/state.ts'];
  expect(found('state', { files })).toEqual(['somewhere/further/down/state.ts', 'app/stateful.ts', 'app/state.spec.ts']);
});

it('has every word, in any order and in capitals or not', () => {
  expect(found('threads State')).toEqual(['src/threads/fe/state.ts', 'src/threads/fe/interstate.ts']);
  expect(found('state threads')).toEqual(found('threads State'));
  expect(found('state nowhere')).toEqual([]);
});

it('takes the first letters of words, and letters apart within a name', () => {
  expect(found('scfest')).toEqual(['src/code/fe/state.ts', 'src/code/fe/state.spec.ts']);
  expect(found('opfi')).toEqual(['src/code/fe/openFile.ts']);
  expect(found('opnfle')).toEqual(['src/code/fe/openFile.ts']);
  // The letters are all there in this order, but in the middle of folders’ names
  expect(found('rcde')).toEqual([]);
});

it('marks what was found, in the name and in the folder', () => {
  expect(shown('state', 'src/state/state.ts')).toEqual(['src/state', '[state].ts']);
  expect(shown('file', 'src/profile/openFile.ts')).toEqual(['src/profile', 'open[File].ts']);
  expect(shown('code state', 'src/code/fe/state.ts')).toEqual(['src/[code]/fe', '[state].ts']);
  expect(shown('fe/state', 'src/code/fe/state.ts')).toEqual(['src/code/[fe]', '[state].ts']);
  expect(shown('fest', 'src/fest-off/fe/state.ts')).toEqual(['src/[fest]-off/fe', 'state.ts']);
  expect(shown('cofst', 'src/code/fe/state.ts')).toEqual(['src/[co]de/[f]e', '[st]ate.ts']);
  expect(shown('app', 'app.ts')).toEqual(['', '[app].ts']);
  // Where a word begins with it, before where it is first
  expect(shown('state', 'src/interstate-state.ts')).toEqual(['src', 'interstate-[state].ts']);
});

it('puts what was opened last first among equals, and never before a better answer', () => {
  const opened = ['src/threads/fe/interstate.ts', 'src/threads/fe/state.ts'];
  expect(found('state', { opened, limit: 3 })).toEqual(['src/threads/fe/state.ts', 'src/code/fe/state.ts', 'src/code/fe/state.spec.ts']);
});

it('lists what was opened, the last one first, and then the rest, before anything is typed', () => {
  const opened = ['src/threads/fe/state.ts', 'gone.ts', 'README.md'];
  expect(found(' ', { opened, limit: 3 })).toEqual(['src/threads/fe/state.ts', 'README.md', 'src/app.ts']);
});

it('marks beside a letter that is longer when it is small', () => {
  expect(shown('app', 'İ/app.ts')).toEqual(['İ', '[app].ts']);
});
