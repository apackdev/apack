// Code that was adapted from a third party into the app's own files is credited in its notices: a shipped source that says
// it was adapted, ported or copied from elsewhere is named in `ADAPTED`, with the texts of its upstream's license.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { population } from '@apackdev/sdk/testing';
import { ADAPTED, ADAPTED_FIRST_PARTY, shippedSource, uncreditedAdaptations } from '../../../scripts/lib/third-party-notices.ts';
import { repoFiles } from './_support/repo-files.ts';

const credit = { file: 'packages/a/src/ported.ts', upstream: 'up', license: 'MIT', files: ['up-LICENSE'] };

it('reports a shipped source that says it was adapted, ported or copied from elsewhere and is not credited', () => {
  const sources = ['Adapted from x', 'ported from y', 'Copied from z'].map((text, i) => ({
    file: `packages/a/src/f${i}.ts`,
    text: `// ${text}`,
  }));
  expect(uncreditedAdaptations(sources, [], {})).toEqual(
    sources.map(({ file }) => expect.stringContaining(`${file} says its code was adapted from elsewhere, and ADAPTED does not credit it`)),
  );
});

it('passes a credited file or an excused one, and source the app does not ship', () => {
  const sources = [
    { file: credit.file, text: '// Ported from up' },
    { file: 'native/speech/helper.swift', text: '// adapted from our own helper' },
    { file: 'packages/a/tests/a.spec.ts', text: '// copied from upstream' },
    { file: 'packages/a/src/CLAUDE.md', text: 'ported from somewhere' },
    { file: 'packages/a/src/plain.ts', text: '// imported from a module' },
  ];
  expect(uncreditedAdaptations(sources, [credit], { 'native/speech/helper.swift': 'first-party' })).toEqual([]);
});

it('reports an entry naming a file that no longer says it was adapted, or is gone', () => {
  expect(uncreditedAdaptations([{ file: credit.file, text: '// all ours now' }], [credit], { 'native/x.sh': 'why' })).toEqual([
    expect.stringContaining(`${credit.file} is named in ADAPTED or ADAPTED_FIRST_PARTY, and no shipped source by that name says`),
    expect.stringContaining('native/x.sh is named in ADAPTED or ADAPTED_FIRST_PARTY'),
  ]);
});

it('credits every shipped source in the tree that says it was adapted, each with its texts committed', () => {
  const sources = population('shipped source files', repoFiles('packages', 'native').filter(shippedSource), { atLeast: 500 }).map(
    (file) => ({ file, text: fs.readFileSync(path.join(REPO_ROOT, file), 'utf8') }),
  );
  expect(uncreditedAdaptations(sources)).toEqual([]);
  expect(ADAPTED.length + Object.keys(ADAPTED_FIRST_PARTY).length).toBeGreaterThan(0);
  const named = ADAPTED.flatMap(({ files }) => files);
  expect(named.filter((file) => !fs.existsSync(path.join(REPO_ROOT, 'build', 'licenses', file)))).toEqual([]);
});
