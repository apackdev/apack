#!/usr/bin/env node
// `npm run check:links`: what a document sends its reader to is there: the file a relative link leads to, the heading
// it names, and the script of an `npm run <script> -w <workspace>`. Nothing else fails when one of them moves.
//
// Every Markdown file is read but the archive's, which say what was so on their day, and a test fixture's, which are
// data. A link from a live document into the archive is held like any other. A path in backticks is not, so one that a
// reader is meant to follow is written as a link.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { treeFiles } from './lib/runner.ts';
import { WORKSPACES } from './lib/steps.ts';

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

/** Each workspace's scripts, by its name and by its directory, since `-w` takes either */
export type Scripts = ReadonlyMap<string, readonly string[]>;

/** Each command of `text` that asks a workspace for a script it does not have, which npm answers by doing nothing */
export const missingScripts = (file: string, text: string, scripts: Scripts): string[] =>
  [...text.matchAll(/npm (run [\w:-]+|test) +-w ([\w@/.-]+)/g)]
    .filter(([, script, workspace]) => !scripts.get(workspace!)?.includes(script!.replace('run ', '')))
    .map(([command]) => `${file}: ${command}: no such script`);

if (import.meta.main) {
  const files = [...treeFiles(REPO_ROOT).keys()];
  const read = (file: string): string => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
  const repository = repositoryOf(files, read);
  const scripts: Scripts = new Map(
    [...WORKSPACES].flatMap(([dir, { name, scripts = {} }]) => [name, `packages/${dir}`].map((by) => [by, Object.keys(scripts)] as const)),
  );
  const documents = files.filter((file) => file.endsWith('.md') && !file.startsWith('docs/archive/') && !file.includes('/fixtures/'));

  const problems = documents.flatMap((file) => [...deadLinks(file, repository), ...missingScripts(file, read(file), scripts)]);
  console.log(problems.length > 0 ? problems.join('\n') : `Every link in ${documents.length} documents leads somewhere`);
  process.exitCode = problems.length > 0 ? 1 : 0;
}
