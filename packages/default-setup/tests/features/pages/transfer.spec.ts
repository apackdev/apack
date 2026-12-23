// Pages out to a folder and in again, with their pictures.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { testMediaPath } from '@apackdev/testing/harness';
import { afterEach, describe, expect, it } from 'vitest';
import type { FiledPage } from '#features/pages/codec.ts';
import type { PageId } from '#features/pages/entities.ts';
import type { PageBranch } from '#features/pages/folder.ts';
import { readPages, writePages } from '#features/pages/transfer.ts';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function folderOf(files: Record<string, string> = {}): string {
  const folder = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pages-transfer-'));
  made.push(folder);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
  return folder;
}

const filesIn = (folder: string) =>
  fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .toSorted();

/** Keeps a picture for a page as the editor does, and answers its address */
function picture(page: string, name: string, bytes: string): string {
  fs.mkdirSync(testMediaPath(page), { recursive: true });
  fs.writeFileSync(path.join(testMediaPath(page), name), bytes);
  return `media://${page}/${name}`;
}

/** What a page's text shows, by the bytes the app keeps for each of its pictures */
const shownIn = (content: string) =>
  [...content.matchAll(/media:\/\/([^/]+)\/([^)?]+)(\?w=\d+)?/g)].map(
    ([, page, name, width = '']) => fs.readFileSync(path.join(testMediaPath(page), name), 'utf8') + width,
  );

const branch = (id: string, content: string, under: PageBranch[] = []): PageBranch => ({
  page: {
    id: id as PageId,
    title: id.replace('Document-', ''),
    content,
    tags: ['t'],
    favorite: true,
    hideCompleted: false,
    type: 'command',
  } satisfies FiledPage,
  under,
});

describe('pages with pictures', () => {
  it('come back from the folder they were written to', async () => {
    const one = picture('Document-plans', 'one.png', 'ONE');
    const two = picture('Document-other', 'two.png', 'TWO');
    const content = `![first](${one}?w=50) and ![](${two})\n\n![web](https://example.com/3.png)`;
    const { directory: folder, ...written } = await writePages(
      [branch('Document-plans', content, [branch('Document-now', `![](${one})`)]), branch('Document-ideas', '')],
      folderOf(),
    );
    expect(written).toEqual({ pages: 3, pictures: 3, problems: [] });
    expect(filesIn(folder)).toEqual(['ideas.md', 'plans/index.md', 'plans/media/one.png', 'plans/media/two.png', 'plans/now.md']);
    expect(fs.readFileSync(path.join(folder, 'plans/index.md'), 'utf8')).toContain(
      '![first](media/one.png#w=50) and ![](media/two.png)\n\n![web](https://example.com/3.png)\n',
    );

    fs.rmSync(testMediaPath(), { recursive: true });
    const { pages, pictures, problems } = await readPages(folder);
    expect(pages.map(({ id, parent, page }) => [id, parent, page.type, page.tags, page.favorite])).toEqual([
      ['Document-plans', undefined, 'command', ['t'], true],
      ['Document-now', 'Document-plans', 'command', ['t'], true],
      ['Document-ideas', undefined, 'command', ['t'], true],
    ]);
    expect(pages.map(({ page }) => shownIn(page.content))).toEqual([['ONE?w=50', 'TWO'], ['ONE'], []]);
    expect(pages[0].page.content).toContain('media://Document-plans/');
    expect(pages[0].page.content).toContain('![web](https://example.com/3.png)');
    expect({ pictures, problems }).toEqual({ pictures: 3, problems: [] });
  });

  it('are written without one that is gone, which is said', async () => {
    const { directory, problems } = await writePages(
      [branch('Document-a', '![](media://Document-a/gone.png) ![](media://../secrets.json)')],
      folderOf(),
    );
    expect(problems).toEqual(['a.md: a picture it shows is gone']);
    expect(filesIn(directory)).toEqual(['a.md']);
  });

  it('are written into a folder of their own, and what is beside it stays as it was', async () => {
    const mine = { 'a.md': 'mine', 'media/one.png': 'mine' };
    const folder = folderOf(mine);
    const first = await writePages([branch('Document-a', 'first')], folder);
    const second = await writePages([branch('Document-a', 'second')], folder);
    for (const [name, text] of Object.entries(mine)) expect(fs.readFileSync(path.join(folder, name), 'utf8')).toBe(text);
    expect(filesIn(folder)).toHaveLength(4);
    expect([first, second].map(({ directory }) => fs.readFileSync(path.join(directory, 'a.md'), 'utf8').split('\n').at(-2))).toEqual([
      'first',
      'second',
    ]);
    expect([first, second].map(({ directory }) => path.dirname(directory))).toEqual([folder, folder]);
  });
});

describe('a folder from elsewhere', () => {
  it('gives its pages, and the pictures they show from it', async () => {
    const outside = folderOf({ 'secret.png': 'SECRET' });
    const folder = folderOf({
      'trip.md': `![](pictures/a%20b.png) ![](<pictures/c.png>) ![](./pictures/100%.png) ![](${path.join(outside, 'secret.png')}) ![](missing.png)`,
      'deep/note.txt': `![](../pictures/c.png) ![](../../${path.basename(outside)}/secret.png)`,
      'pictures/a b.png': 'AB',
      'pictures/c.png': 'C',
      'pictures/100%.png': 'HUNDRED',
      '.obsidian/hidden.md': 'hidden',
      'node_modules/package/README.md': 'not mine',
      'bytes.md': 'a\0b',
    });
    const { pages, pictures, problems } = await readPages(folder);
    expect(pages.map(({ path: file, page }) => [file, page.title, shownIn(page.content)])).toEqual([
      ['deep/index.md', 'deep', []],
      ['deep/note.txt', 'note', ['C']],
      ['trip.md', 'trip', ['AB', 'C', 'HUNDRED']],
    ]);
    expect(pictures).toBe(4);
    expect(problems.toSorted()).toEqual([
      expect.stringMatching(/^bytes\.md: .*doesn't hold text/),
      'trip.md: the picture "missing.png" can\'t be read',
    ]);
  });

  it('gives the same pages each time, and keeps a picture once', async () => {
    const folder = folderOf({ 'a.md': '![](x.png)', 'x.png': 'X' });
    const [first, second] = [await readPages(folder), await readPages(folder)];
    expect(second).toEqual(first);
    expect(fs.readdirSync(testMediaPath(first.pages[0].id))).toHaveLength(1);
  });

  it.skipIf(process.platform === 'win32')('is read once where a link in it leads back to it', async () => {
    const folder = folderOf({ 'in/a.md': 'a' });
    fs.symlinkSync(folder, path.join(folder, 'in', 'back'));
    expect((await readPages(folder)).pages.map(({ path: file }) => file)).toEqual(['in/index.md', 'in/a.md']);
  });
});
