import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { population } from '@apackdev/sdk/testing';
import { repoFiles } from './_support/repo-files.ts';

/**
 * What a document sends its reader to is there: the file a relative link leads to, the heading it names, and the script
 * of an `npm run <script> -w <workspace>`. Nothing else fails when one of them moves.
 *
 * Every Markdown file is read but the archive's, which say what was so on their day, and a test fixture's, which are
 * data. A link from a live document into the archive is held like any other. A path in backticks is not, so one that a
 * reader is meant to follow is written as a link.
 */

/** Every path a link may lead to, folders included, and the text of each document */
interface Repository {
  readonly paths: ReadonlySet<string>;
  readonly read: (file: string) => string;
}

function repositoryOf(files: readonly string[], read: Repository['read']): Repository {
  const paths = new Set(files);
  for (const file of files) for (let dir = path.posix.dirname(file); !paths.has(dir); dir = path.posix.dirname(dir)) paths.add(dir);
  return { paths, read };
}

const blank = (text: string): string => text.replace(/[^\n]/g, ' ');
const FENCE = /^[ \t]*(```+|~~~+)[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm;
const CODE_SPAN = /(?<!`)(`+)(?!`)(?:(?!\n\s*\n)[\s\S])*?(?<!`)\1(?!`)/g;
/** The target of an inline link or an image, of a reference's definition, and of an HTML element */
const LINK = /\]\(\s*<?([^)\s>]+)|^ {0,3}\[(?!\^)[^\]]+\]:\s*(\S+)|<[^>]*\s(?:href|src)="([^"]+)"/gm;

/** The names GitHub gives a document's headings: lower case, punctuation dropped, a hyphen for each space, a repeat numbered */
function anchorsOf(text: string): ReadonlySet<string> {
  const anchors = new Set<string>();
  for (const [, heading] of text.replace(FENCE, blank).matchAll(/^ {0,3}#{1,6} +(.+?) *$/gm)) {
    const words = heading!.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase();
    const anchor = words.replace(/[^\p{L}\p{N}\p{M}\p{Pc} -]/gu, '').replaceAll(' ', '-');
    let name = anchor;
    for (let repeat = 1; anchors.has(name); repeat++) name = `${anchor}-${repeat}`;
    anchors.add(name);
  }
  return anchors;
}

function deadLinks(file: string, { paths, read }: Repository): string[] {
  const prose = read(file).replace(FENCE, blank).replace(CODE_SPAN, blank);
  return [...prose.matchAll(LINK)].flatMap((link) => {
    const target = link.slice(1).find((group) => group !== undefined)!;
    if (/^([a-z][a-z\d+.-]*:|\/\/)/i.test(target)) return [];
    const [to, anchor] = decodeURI(target).split('#');
    const found = to ? path.posix.join(path.posix.dirname(file), to).replace(/\/$/, '') : file;
    const at = `${file}:${prose.slice(0, link.index).split('\n').length}: ${target}`;
    if (!paths.has(found)) return [`${at}: no such file`];
    return anchor && found.endsWith('.md') && !anchorsOf(read(found)).has(anchor) ? [`${at}: no such heading`] : [];
  });
}

/** Each workspace's scripts, by its name and by its directory, since `-w` takes either */
type Scripts = ReadonlyMap<string, readonly string[]>;

const missingScripts = (file: string, text: string, scripts: Scripts): string[] =>
  [...text.matchAll(/npm (run [\w:-]+|test) +-w ([\w@/.-]+)/g)]
    .filter(([, script, workspace]) => !scripts.get(workspace!)?.includes(script!.replace('run ', '')))
    .map(([command]) => `${file}: ${command}`);

describe('a document', () => {
  const read = (file: string): string => fs.readFileSync(path.join(REPO_ROOT, file), 'utf-8');
  const repository = repositoryOf(repoFiles(), read);
  const documents = population(
    'documents',
    repoFiles('*.md').filter((file) => !file.startsWith('docs/archive/') && !file.includes('/fixtures/')),
    { atLeast: 50 },
  );

  it('links to files and headings that are there', () => {
    expect(documents.flatMap((file) => deadLinks(file, repository))).toEqual([]);
  });

  it('names workspace scripts that are there', () => {
    const scripts: Scripts = new Map(
      repoFiles(':(glob)packages/*/package.json').flatMap((manifest) => {
        const { name, scripts = {} } = JSON.parse(read(manifest)) as { name: string; scripts?: Record<string, string> };
        return [name, path.posix.dirname(manifest)].map((workspace) => [workspace, Object.keys(scripts)] as const);
      }),
    );
    expect(documents.flatMap((file) => missingScripts(file, read(file), scripts))).toEqual([]);
  });
});

describe('on made-up documents', () => {
  const FILES: Record<string, string> = {
    'README.md': '# Ours\n',
    'docs/guide.md': '# Guide\n\n## Set up — once\n\n## `run()`, and [why](why.md)\n\n## Notes\n\n## Notes\n\n```md\n## Sample\n```\n',
    'docs/my file.md': '',
    'packages/ui/src/Button.vue': '',
    'packages/ui/banner.png': '',
  };
  const dead = (text: string): string[] => {
    const files: Record<string, string> = { ...FILES, 'docs/page.md': text };
    return deadLinks(
      'docs/page.md',
      repositoryOf(Object.keys(files), (file) => files[file]!),
    ).map((found) => found.replace('docs/page.md:', ''));
  };

  it('finds what is there, however the link is written', () => {
    expect(dead('[a](guide.md) [b](./guide.md "Guide") [c](../README.md#ours) [d](../packages/ui/) [e](..) [f](my%20file.md)')).toEqual([]);
    expect(dead('[a](guide.md#set-up--once) [b](guide.md#run-and-why) [c](guide.md#notes-1) [d](#here)\n\n# Here')).toEqual([]);
    expect(dead('![a](../packages/ui/banner.png) <img alt="b" src="../packages/ui/banner.png" />\n\n[c]: guide.md')).toEqual([]);
  });

  it('reports a file that is not, with its line', () => {
    expect(dead('text\n[a](gone.md)\n[`b`](../packages/ui/src/Gone.vue#L3) [c](Guide.md)')).toEqual([
      '2: gone.md: no such file',
      '3: ../packages/ui/src/Gone.vue#L3: no such file',
      '3: Guide.md: no such file',
    ]);
    expect(dead('![a](gone.png)\n<img src="gone.svg">\n\n[c]: gone.md')).toEqual([
      '1: gone.png: no such file',
      '2: gone.svg: no such file',
      '4: gone.md: no such file',
    ]);
  });

  it('reports a heading that is not, and takes none from an example', () => {
    expect(dead('[a](guide.md#set-up-once) [b](guide.md#sample) [c](guide.md#notes-2) [d](#here)')).toEqual([
      '1: guide.md#set-up-once: no such heading',
      '1: guide.md#sample: no such heading',
      '1: guide.md#notes-2: no such heading',
      '1: #here: no such heading',
    ]);
  });

  it('leaves alone what is no link of ours', () => {
    expect(
      dead('[a](https://example.com/x.md) [b](mailto:a@example.com) `[c](gone.md)`\n\n```md\n[d](gone.md)\n```\n\n[^1]: A note'),
    ).toEqual([]);
  });

  it('reports a command whose workspace has no such script', () => {
    const scripts: Scripts = new Map([
      ['@app/ui', ['test', 'build']],
      ['packages/ui', ['test', 'build']],
    ]);
    const text = 'npm test -w @app/ui, npm run build -w packages/ui, npm run gone -w @app/ui, npm test -w @app/gone, npm run x -w <pack>';
    expect(missingScripts('a.md', text, scripts)).toEqual(['a.md: npm run gone -w @app/ui', 'a.md: npm test -w @app/gone']);
  });
});
