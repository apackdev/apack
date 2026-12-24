#!/usr/bin/env node
// `npm run check:links`: what a document sends its reader to is there: the file a relative link leads to, the heading
// it names, and the script of an `npm run`. And a sample whose first line is a comment with a file's path stands in that
// file as it is shown. Nothing else fails when one of them moves or changes.
//
// Every Markdown file is read but the archive's and the changelog, which say what was so on their day, and a test
// fixture's, which are data. A link from a live document into the archive is held like any other. A path in backticks is
// not, so one that a reader is meant to follow is written as a link.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { treePaths } from './lib/runner.ts';

/** Every path a link may lead to, folders included, and the text of each document */
interface Repository {
  readonly paths: ReadonlySet<string>;
  readonly read: (file: string) => string;
}

export function repositoryOf(files: readonly string[], read: Repository['read']): Repository {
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

/** `file:line: target: what is not there` for each link of `file` that leads nowhere */
export function deadLinks(file: string, { paths, read }: Repository): string[] {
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

/** The first line of a sample that is taken from a file: a comment with its path from the root, and nothing else */
const TAKEN_FROM = /^(?:\/\/|<!--) (\S+\.\w+)(?: -->)?$/;
/** A line that stands for what a sample leaves out */
const LEFT_OUT = /^[ \t]*(?:\/\/ …|<!-- … -->)\n/m;

interface Sample {
  readonly line: number;
  readonly language: string;
  /** The file it is taken from, for one that names it */
  readonly source?: string;
  readonly code: string;
}

export const samplesOf = (text: string): Sample[] =>
  [...text.matchAll(FENCE)].map((fence) => {
    const [opening = '', ...lines] = fence[0].split('\n').slice(0, -1);
    const source = TAKEN_FROM.exec(lines[0] ?? '')?.[1];
    return {
      line: text.slice(0, fence.index).split('\n').length,
      language: opening.replace(/^[ \t]*[`~]+/, '').trim(),
      source,
      code: lines.slice(source === undefined ? 0 : 1).join('\n'),
    };
  });

/** `file:line: source: what is not so` for each sample of `file` that its source doesn't have, part by part and in its order */
export const staleSamples = (file: string, { paths, read }: Repository): string[] =>
  samplesOf(read(file)).flatMap(({ line, source, code }) => {
    if (source === undefined) return [];
    const at = `${file}:${line}: ${source}`;
    if (!paths.has(source)) return [`${at}: no such file`];
    let rest = `\n${read(source)}`;
    for (const part of `${code}\n`.split(LEFT_OUT).filter((text) => text.trim() !== '')) {
      const found = rest.indexOf(`\n${part}`);
      if (found < 0) {
        const lines = part.split('\n').slice(0, -1);
        const other = lines.find((_, n) => !rest.includes(`\n${lines.slice(0, n + 1).join('\n')}\n`))!;
        return [`${at}: not there as it is shown, from “${other.trim()}” on`];
      }
      rest = rest.slice(found + part.length);
    }
    return [];
  });

/** The guide whose samples are all code of this repository, which its reader can open, run and break */
const TAKEN_WHOLLY = 'docs/authoring-packs.md';

export const inventedSamples = (file: string, text: string): string[] =>
  samplesOf(text)
    .filter(({ language, source }) => ['ts', 'vue'].includes(language) && source === undefined)
    .map(({ line }) => `${file}:${line}: a sample that names no file`);

/** The scripts of every package, by its name and by its folder, since `-w` takes either */
export type Scripts = ReadonlyMap<string, readonly string[]>;

/**
 * Each command of `text` that asks for a script which isn't there. One that names a workspace asks that one. Any other may be
 * run in whichever package its document speaks of, so it is enough that one has it
 */
export function missingScripts(file: string, text: string, scripts: Scripts): string[] {
  const all = [...scripts.values()].flat();
  return [...text.matchAll(/npm (run [\w:-]+|test)(?![\w:*<-]| +-w +<)(?: +-w ([\w@/.-]+))?/g)]
    .filter(([, script, workspace]) => !(workspace ? scripts.get(workspace) : all)?.includes(script!.replace('run ', '')))
    .map(([command]) => `${file}: ${command}: no such script`);
}

if (import.meta.main) {
  const files = treePaths(REPO_ROOT);
  const read = (file: string): string => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
  const repository = repositoryOf(files, read);
  const packages = files.filter((file) => path.posix.basename(file) === 'package.json' && !file.includes('/fixtures/'));
  const scripts: Scripts = new Map(
    packages.flatMap((file) => {
      const { name, scripts = {} } = JSON.parse(read(file)) as { name: string; scripts?: Record<string, string> };
      return [name, path.posix.dirname(file)].map((by) => [by, Object.keys(scripts)] as const);
    }),
  );
  const isRead = (file: string): boolean => file !== 'CHANGELOG.md' && !file.startsWith('docs/archive/') && !file.includes('/fixtures/');
  const documents = files.filter((file) => file.endsWith('.md') && isRead(file));

  const problems = [
    ...documents.flatMap((file) => [
      ...deadLinks(file, repository),
      ...staleSamples(file, repository),
      ...missingScripts(file, read(file), scripts),
    ]),
    ...inventedSamples(TAKEN_WHOLLY, read(TAKEN_WHOLLY)),
  ];
  const samples = documents.flatMap((file) => samplesOf(read(file))).filter(({ source }) => source !== undefined);
  const fine = `Every link in ${documents.length} documents leads somewhere, and ${samples.length} samples are as their files have them`;
  console.log(problems.length > 0 ? problems.join('\n') : fine);
  process.exitCode = problems.length > 0 ? 1 : 0;
}
