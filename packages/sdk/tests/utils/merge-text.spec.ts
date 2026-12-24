// Two hands in one text: what each changed is in what comes out, or the merge says that it can't be done.
import { describe, expect, it } from 'vitest';
import { keepSpelling, mergeText } from '../../src/utils/merge-text.ts';

/** The same numbers for the same seed, from 0 up to a limit */
function numbers(seed: number) {
  let state = seed + 1;
  return (limit: number) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
}

describe('a text two people changed', () => {
  const base = 'one\ntwo\nthree\nfour';
  const both = (theirs: string, mine: string) =>
    mergeText(base, theirs.replaceAll(' ', '\n'), mine.replaceAll(' ', '\n'))?.replaceAll('\n', ' ');

  it('is what both made of it, where they changed different lines', () => {
    expect(both('ONE two three four', 'one two three FOUR')).toBe('ONE two three FOUR');
    expect(both('ONE two three four', 'one TWO three four'), 'lines beside each other').toBe('ONE TWO three four');
    expect(both('zero one two three four', 'one two three four five')).toBe('zero one two three four five');
    expect(both('one three four', 'one two three four five'), 'a line taken out').toBe('one three four five');
    expect(both('A one two B three four', 'one two three C four D')).toBe('A one two B three C four D');
  });

  it('is the one that changed, where the other did not, and both when they did the same', () => {
    expect(both('one 2 three four', 'one two three four')).toBe('one 2 three four');
    expect(both('one two three four', 'one 2 three four')).toBe('one 2 three four');
    expect(both('one 2 three four five', 'one 2 three four five')).toBe('one 2 three four five');
    expect(both('one 2 three four', 'one 2 three FOUR')).toBe('one 2 three FOUR');
  });

  it('keeps what both added in one place, and what one added beside a line the other changed', () => {
    expect(both('one two three four a', 'one two three four b')).toBe('one two three four a b');
    expect(both('one x two three four', 'one TWO three four')).toBe('one x TWO three four');
    expect(both('one TWO three four', 'one x two three four')).toBe('one x TWO three four');
    expect(both('one TWO three four', 'one two x three four')).toBe('one TWO x three four');
  });

  it('is nothing where both changed the same lines, each their own way', () => {
    expect(both('one 2 three four', 'one ii three four')).toBeUndefined();
    expect(both('one three four', 'one TWO three four'), 'taken out and changed').toBeUndefined();
    expect(both('one x y four', 'one two z four')).toBeUndefined();
    expect(both('one four', 'one two x three four'), 'added in what was taken out').toBeUndefined();
    expect(mergeText('', 'theirs', 'mine')).toBeUndefined();
  });

  it('holds every line that either added, and none that either took out', () => {
    let merged = 0;
    for (let seed = 0; seed < 300; seed++) {
      const next = numbers(seed);
      const lines = Array.from({ length: 1 + next(12) }, (_, index) => (next(3) === 0 ? '' : `line ${index}`));
      const edit = (who: string) => {
        const edited = [...lines];
        for (let count = 1 + next(3); count > 0; count--)
          edited.splice(next(edited.length + 1), next(2), ...Array.from({ length: next(3) }, (_, index) => `${who} ${count}.${index}`));
        return edited;
      };
      const [theirs, mine] = [edit('theirs'), edit('mine')];
      const outcome = mergeText(lines.join('\n'), theirs.join('\n'), mine.join('\n'));
      if (outcome === undefined) continue;
      merged++;
      const found = outcome.split('\n');
      const added = (line: string) => /theirs|mine/.test(line);
      expect(found.filter(added).toSorted()).toEqual([...theirs, ...mine].filter(added).toSorted());
      const kept = (line: string) => line.startsWith('line');
      expect(found.filter(kept)).toEqual(lines.filter((line) => kept(line) && theirs.includes(line) && mine.includes(line)));
      expect(found.filter((line) => line.startsWith('mine'))).toEqual(mine.filter((line) => line.startsWith('mine')));
    }
    expect(merged).toBeGreaterThan(100);
  });
});

describe('a text an editor writes its own way', () => {
  const source = `# Title
Hard wrapped, over
two lines.

<!-- a comment -->

* one
* two

  more of two

* three

***

See [the docs][docs].

| a | b |
|--|:-:|
| 1 | 2 |

[docs]: https://example.com
`;
  const written = `# Title

Hard wrapped, over two lines.

- one
- two

  more of two

- three

---

See [the docs](https://example.com).

| a   | b   |
| --- | --- |
| 1   | 2   |`;

  /** The source after an edit made to what the editor writes */
  const after = (edit: (written: string) => string) => keepSpelling(source, written, edit(written));

  it('stays as it was when nothing was edited', () => {
    expect(after((text) => text)).toBe(source);
  });

  it('changes in the block that was edited, and nowhere else', () => {
    expect(after((text) => text.replace('| 1 ', '| 9 '))).toBe(
      source.replace('| a | b |\n|--|:-:|\n| 1 | 2 |', '| a   | b   |\n| --- | --- |\n| 9   | 2   |'),
    );
    expect(after((text) => text.replace('two lines.', 'three lines.'))).toBe(
      source.replace('Hard wrapped, over\ntwo lines.', '\nHard wrapped, over three lines.'),
    );
    expect(
      after((text) => text.replace('- two', '- 2')),
      'a list is one',
    ).toBe(source.replace('* one\n* two\n\n  more of two\n\n* three', '- one\n- 2\n\n  more of two\n\n- three'));
  });

  it('takes what was added and leaves out what was taken out', () => {
    expect(after((text) => text.replace('---\n\nSee', '---\n\nNew.\n\nSee'))).toBe(source.replace('***\n\n', '***\n\nNew.\n\n'));
    expect(after((text) => `${text}\n\nLast.`)).toBe(
      source.replace('| 1 | 2 |\n\n[docs]: https://example.com', '| 1 | 2 |\n\n[docs]: https://example.com\n\nLast.'),
    );
    expect(after((text) => text.replace('---\n\n', ''))).toBe(source.replace('***\n\n', ''));
    expect(after(() => '')).toBe('');
  });

  it('reads the same once something is put between two blocks that no empty line parted', () => {
    const list = ['Say:\n- one\n- two', 'Say:\n\n- one\n- two'] as const;
    expect(keepSpelling(...list, 'Say:\n\n- one\n- 2')).toBe('Say:\n\n- one\n- 2');
    expect(keepSpelling(...list, 'Say:\n\nMore.\n\n- one\n- two')).toBe('Say:\n\nMore.\n\n- one\n- two');
    const code = '~~~sh\n# one\n\n- two\n~~~\n* after';
    expect(keepSpelling(code, '```sh\n# one\n\n- two\n```\n\n- after', '```sh\n# one\n\n- 2\n```\n\n- after')).toBe(
      '```sh\n# one\n\n- 2\n```\n\n* after',
    );
  });

  it('holds what the editor shows, whatever is edited where', () => {
    const words = ['alpha', 'beta', 'gamma', 'delta'];
    const letters = (text: string) => text.replace(/<!--.*?-->/g, '').replace(/[^\p{L}]/gu, '');
    for (let seed = 0; seed < 300; seed++) {
      const next = numbers(seed);
      const word = () => words[next(words.length)];
      const blocks = Array.from({ length: 1 + next(8) }, () => {
        const said = [word(), word()];
        return { source: next(2) ? said.join('\n') : `*${said.join(' ')}*`, written: said.join(' ') };
      });
      const given = blocks.flatMap((block) => (next(4) === 0 ? [`<!-- ${word()} -->`, block.source] : [block.source])).join('\n\n');
      const before = blocks.map((block) => block.written);
      const now = [...before];
      for (let count = next(4); count > 0; count--) now.splice(next(now.length + 1), next(3), ...Array.from({ length: next(3) }, word));
      expect(letters(keepSpelling(given, before.join('\n\n'), now.join('\n\n')))).toBe(letters(now.join('\n\n')));
    }
  });
});
