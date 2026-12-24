import { expect, it } from 'vitest';
import {
  foldersAbove,
  isAtOrUnder,
  lastNameOf,
  parentOf,
  pathFrom,
  pathIn,
  patternOf,
  wholeName,
} from '#features/code/fe/utils/file-paths.ts';

it('tells what is in a folder from what is beside it, at the top of a disk too', () => {
  expect(isAtOrUnder('/work', '/work')).toBe(true);
  expect(isAtOrUnder('/work/src/a.ts', '/work')).toBe(true);
  expect(isAtOrUnder('/workshop/a.ts', '/work')).toBe(false);
  expect(isAtOrUnder('/a.ts', '/')).toBe(true);
  expect(isAtOrUnder('C:\\src\\a.ts', 'C:\\')).toBe(true);
});

it('takes a path apart and puts it together, at the top of a disk too', () => {
  const placesOf = (path: string) => ({ folder: parentOf(path), name: lastNameOf(path) });
  expect(placesOf('/work/src/a.ts')).toEqual({ folder: '/work/src', name: 'a.ts' });
  expect(placesOf('/a.ts')).toEqual({ folder: '/', name: 'a.ts' });
  expect(placesOf('/')).toEqual({ folder: '/', name: '/' });
  expect(placesOf('C:\\src\\a.ts')).toEqual({ folder: 'C:\\src', name: 'a.ts' });
  expect(placesOf('C:\\a.ts')).toEqual({ folder: 'C:\\', name: 'a.ts' });
  // What Windows parts paths with is a letter of a name elsewhere
  expect(placesOf('/work/a\\b.ts')).toEqual({ folder: '/work', name: 'a\\b.ts' });

  for (const folder of ['/work', '/', 'C:\\src', 'C:\\']) {
    const path = pathIn(folder, 'a.ts');
    expect([parentOf(path), lastNameOf(path), pathFrom(folder, path)]).toEqual([folder, 'a.ts', 'a.ts']);
  }
});

it('says which folders something is in, up to the one that is open', () => {
  expect(foldersAbove('/work/src/deep/a.ts', '/work')).toEqual(['/work/src/deep', '/work/src']);
  expect(foldersAbove('/work/a.ts', '/work')).toEqual([]);
  expect(foldersAbove('/src/a.ts', '/')).toEqual(['/src']);
  expect(foldersAbove('C:\\src\\deep\\a.ts', 'C:\\')).toEqual(['C:\\src\\deep', 'C:\\src']);
  expect(foldersAbove('/workshop/src/a.ts', '/work'), 'it is in another').toEqual([]);
});

it('names a folder for a search as a pattern does, whatever parts its path', () => {
  expect(patternOf('/work/src/deep', '/work')).toBe('src/deep/**');
  expect(patternOf('/usr', '/')).toBe('usr/**');
  expect(patternOf('C:\\work\\src\\[id]', 'C:\\work')).toBe('src/\\[id\\]/**');
  expect(patternOf('C:\\src', 'C:\\')).toBe('src/**');
});

it('says of a renamed file where it was', () => {
  expect(wholeName({ path: 'src/a.ts' })).toBe('src/a.ts');
  expect(wholeName({ path: 'src/b.ts', originalPath: 'src/a.ts' })).toBe('src/a.ts → src/b.ts');
});
