import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ContentCompileContext } from '@apackdev/sdk/content';
import { CONTENT_INDEX_FILE } from '@apackdev/sdk/framework';
import type { ContentFormat } from '@apackdev/sdk/define';
import { compileContent, type ContentToCompile } from '../../src/pack-build/content-compiler.ts';

let root: string;
let out: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-content-compiler-'));
  out = path.join(root, 'dist');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
}

const read = (file: string) => JSON.parse(fs.readFileSync(path.join(out, file), 'utf-8'));
const recordsOf = (key: string) => read(`${key}.content.json`).records;

/** Compiles these sources of a pack, as `apack pack build` does */
const compile = (sources: Record<string, ContentToCompile>): Promise<Record<string, number>> =>
  compileContent({ packDir: root, outputDir: out, content: { packId: 'demo', sources }, log: () => {} });

/** A source of the pack's own, in this format */
const own = (from: string, format: ContentFormat): ContentToCompile => ({ path: from, format, entities: [format.entity].flat() });

const MEMOS = {
  format: 'markdown-tree',
  entity: 'Memo',
  identity: ['title', 'parent'],
  tree: { branch: 'index.md' },
  media: 'media',
  fields: {
    title: { from: 'frontmatter.title', default: 'filename', type: 'string' },
    pinned: { from: 'frontmatter.pinned', default: false },
    body: { from: 'body' },
  },
} as const satisfies ContentFormat;
const memos = (changes: object = {}) => own('content/memos', { ...MEMOS, ...changes });

describe('a source with nothing at its path', () => {
  // Content with no items is how a pack removes what it wrote, so a path nothing is at can't compile to that
  it.each<[string, ContentFormat]>([
    ['a folder of Markdown files', MEMOS],
    ['a list in JSON', { format: 'json', entity: 'Tag', identity: ['name'] }],
    ["what the pack's own compiler reads", { compile: () => [], entity: 'Color', identity: ['name'] }],
  ])('is refused: %s', async (_, format) => {
    await expect(compile({ items: own('moved', format) })).rejects.toThrow(
      `Content "items": source path does not exist: ${path.join(root, 'moved')}`,
    );
    expect(fs.existsSync(path.join(out, CONTENT_INDEX_FILE))).toBe(false);
  });

  it('is not a folder with nothing in it, which compiles to no items', async () => {
    fs.mkdirSync(path.join(root, 'content/memos'), { recursive: true });
    expect(await compile({ memos: memos() })).toEqual({ memos: 0 });
  });
});

describe('a folder of Markdown files', () => {
  it('becomes the entities its format says, with its media beside them and an index of both', async () => {
    write('content/memos/first.md', '---\ntitle: 2024\npinned: true\n---\nHello ![pic](media/pic.png)\n');
    write('content/memos/group/index.md', '---\ntitle: Group\n---\nGroup body\n');
    write('content/memos/group/child-memo.md', 'Child body\n');
    write('content/memos/media/pic.png', 'PNG');
    const counts = await compile({ memos: memos() });

    const [first, group] = recordsOf('memos');
    expect(first).toEqual({
      entity: 'Memo',
      title: '2024',
      pinned: true,
      body: 'Hello ![pic](media/pic.png)\n',
      contentHash: expect.stringMatching(/^[0-9a-f]{16}$/),
    });
    expect(group).toMatchObject({ title: 'Group', children: [{ entity: 'Memo', title: 'child memo', pinned: false }] });
    expect(fs.readFileSync(path.join(out, 'media/memos/pic.png'), 'utf-8')).toBe('PNG');
    expect(read(CONTENT_INDEX_FILE)).toEqual({
      version: 1,
      packId: 'demo',
      entries: [{ key: 'memos', identity: ['title', 'parent'], count: 3, items: [{ key: '2024' }, { key: 'Group', childCount: 1 }] }],
    });
    expect(counts).toEqual({ memos: 3 });
  });

  it('makes a folder an entity of its own where the format says one', async () => {
    write('content/memos/group/child.md', 'Child body\n');
    await compile({ memos: { ...memos({ tree: { branchEntity: 'Folder' } }), entities: ['Memo', 'Folder'] } });
    expect(recordsOf('memos')).toMatchObject([{ entity: 'Folder', title: 'group', children: [{ entity: 'Memo', title: 'child' }] }]);
  });

  // The app looks again at an item whose hash has moved, and at what is in a folder whose own has
  it('has a hash for each item, which moves with what the item says and with what is in it', async () => {
    const hashes = async () => {
      await compile({ memos: memos() });
      const [group] = recordsOf('memos');
      return { group: group.contentHash, child: group.children[0].contentHash };
    };
    write('content/memos/group/index.md', '---\ntitle: Group\n---\nGroup body\n');
    write('content/memos/group/child.md', 'Child body\n');
    const written = await hashes();
    expect(await hashes()).toEqual(written);

    write('content/memos/group/index.md', '---\ntitle: Group\npinned: true\n---\nGroup body\n');
    const pinned = await hashes();
    expect(pinned).toEqual({ group: expect.not.stringMatching(written.group), child: written.child });

    write('content/memos/group/child.md', 'Another body\n');
    const edited = await hashes();
    expect(edited.child).not.toBe(pinned.child);
    expect(edited.group).not.toBe(pinned.group);
  });

  it('takes what is written and left empty for not said', async () => {
    write('content/memos/blank.md', '---\ntitle:\npinned:\n---\nBlank\n');
    write('content/memos/empty-string.md', '---\ntitle: ""\n---\nEmpty\n');
    await compile({ memos: memos() });
    expect(recordsOf('memos')).toMatchObject([
      { title: 'blank', pinned: false },
      { title: 'empty string', pinned: false },
    ]);
  });

  it('leaves out its media folder and no other: one named media in it is written like any', async () => {
    write('content/memos/media/index.md', '---\ntitle: Media notes\n---\n');
    write('content/memos/media/clip.md', 'Clip\n');
    write('content/memos/assets/pic.png', 'PNG');
    write('content/memos/assets/stray.md', 'Not a memo\n');
    await compile({ memos: memos({ media: 'assets' }) });
    expect(recordsOf('memos')).toMatchObject([{ title: 'Media notes', children: [{ title: 'clip' }] }]);
    expect(fs.readdirSync(path.join(out, 'media/memos'))).toEqual(['pic.png', 'stray.md']);

    await compile({ memos: memos({ media: undefined }) });
    expect(recordsOf('memos')).toMatchObject([{ title: 'assets' }, { title: 'Media notes' }]);
  });

  // It is copied whole, so one that led out of the source would put files into the build that nobody meant to ship
  it.each(['..', '../../secrets', '/etc', '.'])('refuses %s as the media in it', async (media) => {
    write('content/memos/first.md', 'Hello\n');
    write('secrets/key.txt', 'secret');
    await expect(compile({ memos: memos({ media }) })).rejects.toThrow(
      `Content "memos": its media "${media}" has to be a folder inside it`,
    );
    expect(fs.existsSync(path.join(out, 'media'))).toBe(false);
  });

  it('may have CRLF line endings or a byte order mark', async () => {
    write('content/memos/crlf.md', '---\r\ntitle: Windows\r\npinned: true\r\n---\r\nBody\r\n');
    write('content/memos/bom.md', '\uFEFF---\ntitle: Marked\n---\nBody\n');
    await compile({ memos: memos() });
    expect(recordsOf('memos')).toMatchObject([
      { title: 'Marked', pinned: false, body: 'Body\n' },
      { title: 'Windows', pinned: true, body: 'Body\r\n' },
    ]);
  });
});

describe('what an earlier run wrote', () => {
  it("is gone: a dropped key or its media doesn't linger, and other files in the folder stay", async () => {
    write('content/memos/first.md', 'Hello\n');
    write('content/memos/media/pic.png', 'PNG');
    await compile({ memos: memos() });
    write('dist/runtime/index.cjs', '');
    write('dist/notes.json', '{}');

    fs.rmSync(path.join(root, 'content/memos/media'), { recursive: true });
    await compile({ notes: memos() });
    expect(fs.readdirSync(out).sort()).toEqual([CONTENT_INDEX_FILE, 'notes.content.json', 'notes.json', 'runtime']);
  });

  it('is gone when this one fails too', async () => {
    write('content/memos/first.md', 'Hello\n');
    await compile({ memos: memos() });
    write('content/items.json', JSON.stringify([{ entity: 'Other', name: 'x' }]));
    await expect(compile({ items: own('content/items.json', { format: 'json', entity: 'Item', identity: ['name'] }) })).rejects.toThrow();
    expect(fs.readdirSync(out)).toEqual([]);
  });
});

describe('a list in JSON', () => {
  const items = (entity: string | string[] = 'Item') => own('content/items.json', { format: 'json', entity, identity: ['name'] });

  it('becomes the entity its format says, unless an item says another of them', async () => {
    write('content/items.json', JSON.stringify([{ name: 'a', children: [{ name: 'b' }] }]));
    await compile({ items: items() });
    expect(recordsOf('items')).toMatchObject([{ entity: 'Item', name: 'a', children: [{ entity: 'Item', name: 'b' }] }]);

    write(
      'content/items.json',
      JSON.stringify({
        records: [
          { entity: 'Item', name: 'a' },
          { entity: 'Part', name: 'b' },
        ],
      }),
    );
    await compile({ items: items(['Item', 'Part']) });
    expect(recordsOf('items')).toMatchObject([{ entity: 'Item' }, { entity: 'Part' }]);
  });

  it('is refused for an item that is none of its entities, with everything else that is wrong', async () => {
    write('content/items.json', JSON.stringify([{ entity: 'Other', children: [{ entity: 'Item' }, { entity: 'Else' }] }]));
    write('content/parts.json', JSON.stringify([{ name: 'nothing said' }]));
    const parts = own('content/parts.json', { format: 'json', entity: ['Part', 'Item'], identity: ['name'] });
    await expect(compile({ items: items(), parts })).rejects.toThrow(
      `The pack's content doesn't compile:
  ✗ items: items[0]: entity "Other" isn't one of Item
  ✗ items: items[0].children[1]: entity "Else" isn't one of Item
  ✗ parts: items[0]: entity is missing`,
    );
  });
});

describe("a pack's own compiler", () => {
  const tags = (compileTags: (context: ContentCompileContext) => unknown) =>
    own('content/tags.txt', {
      compile: compileTags as Extract<ContentFormat, { compile: unknown }>['compile'],
      entity: 'Tag',
      identity: ['name'],
    });

  it('reads the source itself, and says of an item neither its hash nor the one entity there is', async () => {
    write('content/tags.txt', 'red\nblue\n');
    const lines = ({ path: file, key }: ContentCompileContext) =>
      fs
        .readFileSync(file, 'utf-8')
        .trim()
        .split('\n')
        .map((name) => ({ name, key }));
    await compile({ tags: tags(lines) });
    expect(recordsOf('tags')).toEqual([
      { entity: 'Tag', name: 'red', key: 'tags', contentHash: expect.stringMatching(/^[0-9a-f]{16}$/) },
      { entity: 'Tag', name: 'blue', key: 'tags', contentHash: expect.stringMatching(/^[0-9a-f]{16}$/) },
    ]);
  });

  it.each<[unknown, string[]]>([
    [{ records: [] }, ['output is an object, not a list of items']],
    [
      [{ entity: 'Tag' }, 'b', null],
      ['output[1] is a string, not an item', 'output[2] is null, not an item'],
    ],
    [
      [{ entity: 1, contentHash: 2, children: [{ entity: 'Tag' }, 3] }],
      ["output[0].entity isn't a string", "output[0].contentHash isn't a string", 'output[0].children[1] is a number, not an item'],
    ],
  ])('is refused by name for an answer that holds no items: %j', async (answer, problems) => {
    write('content/tags.txt', 'red\n');
    const said = problems.map((problem) => `  ✗ tags: its \`compile\` answers bad items: ${problem}`).join('\n');
    await expect(compile({ tags: tags(() => answer) })).rejects.toThrow(said);
  });

  it('can read a folder of Markdown files the way the format does', async () => {
    write('content/notes/hello.md', '---\ntitle: Hello\n---\nBody text\n');
    const notes: ContentFormat = {
      entity: 'Note',
      identity: ['title'],
      compile: ({ path: folder, compileMarkdownTree }) =>
        compileMarkdownTree(folder).map(({ frontmatter, body }) => ({ entity: 'Note', title: frontmatter.title, body: body.trim() })),
    };
    await compile({ notes: own('content/notes', notes) });
    expect(recordsOf('notes')).toEqual([{ entity: 'Note', title: 'Hello', body: 'Body text', contentHash: expect.any(String) }]);
  });
});
