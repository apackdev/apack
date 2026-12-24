import { expect, it } from 'vitest';
import { isAtOrUnder, patternOf, wholeName } from '#features/code/fe/utils/file-paths.ts';

it('tells what is in a folder from what is beside it, at the top of a disk too', () => {
  expect(isAtOrUnder('/work', '/work')).toBe(true);
  expect(isAtOrUnder('/work/src/a.ts', '/work')).toBe(true);
  expect(isAtOrUnder('/workshop/a.ts', '/work')).toBe(false);
  expect(isAtOrUnder('/a.ts', '/')).toBe(true);
  expect(isAtOrUnder('C:\\src\\a.ts', 'C:\\')).toBe(true);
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
