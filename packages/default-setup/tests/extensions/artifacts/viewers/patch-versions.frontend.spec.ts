import { expect, it } from 'vitest';
import { patchVersions } from '../../../../src/extensions/artifacts/viewers/patch-versions.ts';

const HEADER = 'diff --git a/q.sql b/q.sql\nindex 3f1..9ab 100644\n--- a/q.sql\n+++ b/q.sql\n';

it('tells the two versions of a hunk apart, also where a changed line starts as a header does', () => {
  const patch = `${HEADER}@@ -1,4 +1,4 @@\n select 1;\n--- the old way\n+++ the new way\n \n select 2;\n`;

  expect(patchVersions(patch)).toEqual({
    original: 'select 1;\n-- the old way\n\nselect 2;',
    modified: 'select 1;\n++ the new way\n\nselect 2;',
  });
});

it('shows that lines are left out between two hunks', () => {
  const patch = `${HEADER}@@ -1,2 +1,1 @@\n first\n-second\n@@ -40,1 +39,2 @@ after\n last\n+more\n`;

  expect(patchVersions(patch)).toEqual({ original: 'first\nsecond\n⋯\nlast', modified: 'first\n⋯\nlast\nmore' });
});

it('leaves out what a patch says of the end of a file, and holds nothing without a hunk', () => {
  expect(patchVersions(`${HEADER}@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n\\ No newline at end of file\n`)).toEqual({
    original: 'a',
    modified: 'b',
  });
  expect(patchVersions(`${HEADER}Binary files differ\n`)).toEqual({ original: '', modified: '' });
});
