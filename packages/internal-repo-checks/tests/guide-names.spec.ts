import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { population } from '@apackdev/sdk/testing';
import { REPOSITORIES } from '../../../scripts/lib/external-packages.mjs';
import { liveGuides } from './_support/repo-docs.ts';
import { repoFiles } from './_support/repo-files.ts';

/**
 * A guide names only what is there: every code name a live guide quotes occurs in the source, and every path it quotes
 * exists.
 *
 * A guide is read before the code, so one naming a function that is gone sends its reader looking for it, and what the
 * sentence around the name says is usually gone too. Nothing else fails on that: a rename the typecheck proves complete
 * leaves the prose as it was.
 *
 * **What it cannot tell is whether a sentence is true.** A name is alive when the code of any source file spells it, so
 * a guide can still describe a function that has changed what it does.
 */

interface Guide {
  readonly file: string;
  readonly text: string;
}

/** One name or path a guide quotes that is not there */
interface Dead {
  readonly name: string;
  readonly at: string;
}

/**
 * Names and paths a guide quotes that are not this repo's to have, each with whose it is. An entry no guide uses, or
 * that the source has come to hold, fails below.
 */
const NOT_OURS: Readonly<Record<string, string>> = {
  getOrThrow: "the naming rule's example of a name that says absence throws",
  ERR_PACKAGE_PATH_NOT_EXPORTED: "Node's error code for a specifier an exports map does not list",
  keepNames: "esbuild's option, which `tsx` sets",
  ModelMessage: "a type of `ai`'s, which a pack imports from there",
  showUntrackedFiles: "git's config key",
  ignoreRevsFile: "git's config key",
  SEARCH_INDEX_FF: "the tag on the library search index's commented-out lines, which its guides say to grep for",
  StrictHostKeyChecking: "ssh's option",
  ComSpec: "Windows' environment variable for its command interpreter",
  NativeCommandError: "PowerShell's error for a program that wrote to stderr",
  MicrosoftWindowsServer: "the publisher in Azure's name for the VM image",
  WindowsServer: "the offer in Azure's name for the VM image",
};

/**
 * The files whose words are not evidence that a name is in use: this one, which spells made-up names, and the
 * vocabulary guard, which lists the names a rename retired.
 */
const NOT_EVIDENCE: ReadonlySet<string> = new Set([
  'packages/internal-repo-checks/tests/guide-names.spec.ts',
  'packages/internal-repo-checks/tests/surface-vocabulary.spec.ts',
]);

const SOURCE = /\.(ts|tsx|mts|cts|vue|mjs|cjs|js|json|sh|ps1|ya?ml|html|css|toml|plist)$/;
const CODE_FILE = /\.(ts|tsx|mts|cts|vue|mjs|cjs|js|sh|ps1|rs)$/;

/** What a build or a run writes, which a checkout need not hold: a path through one is never judged */
const WRITTEN = /(^|\/)(dist|publish|node_modules|__generated__|\.apack)(\/|$)/;

/**
 * Guides whose reader is in a pack of their own, where `src/`, `tests/` and `types/` are that pack's: only a path
 * naming one of this repo's own directories is this repo's.
 */
const FOR_PACK_AUTHORS = /^(docs\/public-facing|packages\/apack-cli\/templates)\//;
const ONLY_THIS_REPO = /^(packages|docs|scripts)\//;

const WORD = /[A-Za-z_$][\w$]*/g;

/** camelCase, PascalCase of two humps or more, or UPPER_SNAKE: the shapes prose does not write by accident */
const isCodeName = (word: string): boolean =>
  /^_*[a-z][a-z0-9]*[A-Z]\w*$/.test(word) || /^_*[A-Z]\w*[a-z0-9][A-Z]\w*$/.test(word) || /^_*[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(word);

const blank = (text: string): string => text.replace(/[^\n]/g, ' ');
const FENCE = /^[ \t]*(```+|~~~+)[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm;

/**
 * Each inline code span with its line, fenced examples left out. A span that is the text of a link to a URL is left
 * out too: that is how a guide names a file of another repository, and the link says where it is.
 */
function codeSpans(text: string): { code: string; line: number }[] {
  const prose = text.replace(FENCE, blank).replace(/\[(`[^`\]]*`|[^`\]])*\]\(https?:[^)]*\)/g, blank);
  return [...prose.matchAll(/(?<!`)`((?:(?!\n\s*\n)[^`])+)`(?!`)/g)].map((match) => ({
    code: match[1]!,
    line: prose.slice(0, match.index).split('\n').length,
  }));
}

/** `<name>Queries` and `trial-<n>.json` stand for many names, and so are none */
const withoutPlaceholders = (code: string): string => code.replace(/[\w./-]*<[a-z][\w -]*>[\w./-]*/g, ' ');

/** The path-shaped tokens of a span, without a `:line` or an `#export` after them */
const pathsIn = (code: string): string[] =>
  withoutPlaceholders(code)
    .split(/[\s'"(),;=|]+/)
    .map((token) =>
      token
        .replace(/#[\w$.]*$/, '')
        .replace(/:\d+(-\d+)?$/, '')
        .replace(/^\.\//, ''),
    )
    .filter((token) => /^[\w.][\w.@-]*(\/[\w.@-]+)*\/?$/.test(token))
    // `.ts` and `.spec.ts` alone are endings
    .filter((token) => token.includes('/') || (CODE_FILE.test(token) && !token.startsWith('.')))
    .map((token) => token.replace(/\/$/, ''));

function deadNames(guide: Guide, known: ReadonlySet<string>): Dead[] {
  return codeSpans(guide.text).flatMap(({ code, line }) => {
    const paths = new Set(pathsIn(code));
    const names =
      withoutPlaceholders(code)
        // An absolute path is some machine's, to the end of its span since one may hold spaces; a repo path is `deadPaths`'
        .replace(/(^|\s)(~?\/[\w.-]+\/|[A-Z]:\\)[\s\S]*/, ' ')
        .replace(/[\w.@/-]+/g, (token) => (paths.has(token.replace(/^\.\//, '')) ? ' ' : token))
        .match(WORD) ?? [];
    return [...new Set(names)]
      .filter((name) => isCodeName(name) && !known.has(name))
      .map((name) => ({ name, at: `${guide.file}:${line}` }));
  });
}

/** The tree a path is looked up in: every file and directory by each tail of its path (`fe/state.ts`), and the root's directories */
interface Tree {
  readonly tails: ReadonlySet<string>;
  readonly top: ReadonlySet<string>;
}

function treeOf(files: readonly string[]): Tree {
  const tails = new Set<string>();
  const top = new Set<string>();
  for (const file of files) {
    const parts = file.split('/');
    if (parts.length > 1) top.add(parts[0]!);
    for (let start = 0; start < parts.length; start++) {
      for (let end = start + 1; end <= parts.length; end++) tails.add(parts.slice(start, end).join('/'));
    }
  }
  return { tails, top };
}

/**
 * A guide spells a path from wherever its sentence is standing: the root, the package or the feature it is about. So a
 * path is there when some file's or directory's path ends in it, with or without its extension (an exports map's
 * `./build/discover`), and one starting at `packages/` or `docs/` is held to all of itself, those being the root's alone.
 *
 * What is judged is a path that starts at one of the root's directories, or that names a code file. Other text with a
 * slash (`and/or`, a ref) is not a path. `written` answers for a file the code writes rather than holds: a pack's
 * `runtime/fe.js`.
 */
function deadPaths(guide: Guide, tree: Tree, written: (file: string) => boolean): Dead[] {
  return codeSpans(guide.text).flatMap(({ code, line }) =>
    pathsIn(code)
      .filter((target) =>
        FOR_PACK_AUTHORS.test(guide.file)
          ? ONLY_THIS_REPO.test(target)
          : CODE_FILE.test(target) || (target.includes('/') && tree.top.has(target.split('/')[0]!)),
      )
      .filter((target) => {
        const tail = target.replace(/^(\.\.\/)+/, '');
        return !WRITTEN.test(target) && !written(target) && !['', '.ts', '/index.ts'].some((rest) => tree.tails.has(tail + rest));
      })
      .map((name) => ({ name, at: `${guide.file}:${line}` })),
  );
}

const read = (file: string): string => fs.readFileSync(path.join(REPO_ROOT, file), 'utf-8');

/**
 * A file's code without its comments, since a comment outlives what it names just as a guide does. By pattern rather
 * than by parser, which over the whole tree would cost more than the rest of this spec: a comment opens at the start of
 * a line or after a space or a bracket, so the `/*` of a glob in a string opens none.
 */
function withoutComments(text: string, file: string): string {
  if (/\.(sh|ps1|ya?ml|toml)$/.test(file)) return text.replace(/(^|\s)#[^\n]*/g, '$1');
  return text.replace(/(^|[\s({[])\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*|<!--[\s\S]*?-->/g, ' ');
}

const wordsOf = (text: string): readonly string[] => text.match(WORD) ?? [];

/** The declarations and code of our other repositories' packages, as npm installed them */
const installedSources = (): string[] =>
  Object.values(REPOSITORIES)
    .flatMap(({ packages }) => Object.keys(packages))
    .flatMap((name) => {
      const dir = path.join(REPO_ROOT, 'node_modules', name);
      return population(
        `${name}'s installed files`,
        fs
          .readdirSync(dir, { recursive: true, encoding: 'utf-8' })
          .filter((file) => /\.(d\.ts|d\.mts|js|mjs)$/.test(file) && !file.includes('node_modules')),
      ).map((file) => path.join('node_modules', name, file));
    });

/** Everything the two rules look a quoted name up in, read once */
function repo(): { guides: readonly Guide[]; known: ReadonlySet<string>; tree: Tree; written: (file: string) => boolean } {
  const files = repoFiles();
  const sources = population(
    'source files',
    files.filter(
      (file) =>
        SOURCE.test(file)
        && !NOT_EVIDENCE.has(file)
        && file !== 'package-lock.json'
        && !file.startsWith('docs/')
        && !file.includes('/__golden__/'),
    ),
    { atLeast: 1000 },
  );
  const known = new Set<string>();
  const literals = new Set<string>();
  for (const file of [...sources, ...installedSources()]) {
    const text = withoutComments(read(file), file);
    for (const word of wordsOf(text)) known.add(word);
    // A path in a string of the product's own code is a file it writes or reads where it runs, by each tail a guide may
    // quote. A spec's is a fixture
    if (/(^|\/)tests\//.test(file)) continue;
    for (const [, literal] of text.matchAll(/['"]([\w./-]*\.(?:js|cjs|mjs|ts|sh|ps1))['"]/g)) {
      const parts = literal!.split('/');
      for (let start = 0; start < parts.length; start++) literals.add(parts.slice(start).join('/'));
    }
  }
  for (const file of files) for (const word of wordsOf(path.posix.basename(file))) known.add(word);
  const guides = population('live guides', liveGuides(), { atLeast: 40 }).map((file) => ({ file, text: read(file) }));
  // A public guide's examples build a pack of their own, so a name one of them writes is that pack's
  for (const { text } of guides.filter(({ file }) => FOR_PACK_AUTHORS.test(file))) {
    for (const [fence] of text.matchAll(FENCE)) for (const word of wordsOf(fence)) known.add(word);
  }
  return { guides, known, tree: treeOf(files), written: (file) => literals.has(file) };
}

const listed = (dead: readonly Dead[]): string[] => dead.filter(({ name }) => !(name in NOT_OURS)).map(({ name, at }) => `${at} ${name}`);

describe('a live guide names only what is there', () => {
  const { guides, known, tree, written } = repo();
  const names = guides.flatMap((guide) => deadNames(guide, known));
  const paths = guides.flatMap((guide) => deadPaths(guide, tree, written));

  it('quotes no code name the source does not hold', () => {
    population(
      'code names quoted',
      guides.flatMap(({ text }) => codeSpans(text).flatMap(({ code }) => wordsOf(code).filter(isCodeName))),
      { atLeast: 1000 },
    );
    expect(
      listed(names),
      'the guide describes something that is gone: find what the sentence is about in the code and '
        + "write what is true now. A name that is another program's goes in NOT_OURS, saying whose",
    ).toEqual([]);
  });

  it('quotes no path that does not exist', () => {
    population(
      'paths quoted',
      guides.flatMap(({ text }) => codeSpans(text).flatMap(({ code }) => pathsIn(code))),
      { atLeast: 500 },
    );
    expect(
      listed(paths),
      "the file moved or went: name where the thing is now. Another repository's file is a link to "
        + 'it there, and a path that stands for many is written with a placeholder (`src/<module>.ts`)',
    ).toEqual([]);
  });

  it('excuses nothing that needs no excuse', () => {
    const used = new Set([...names, ...paths].map(({ name }) => name));
    expect(
      Object.keys(NOT_OURS).filter((name) => !used.has(name)),
      'drop these from NOT_OURS: no guide quotes them, or the ' + 'source has them now',
    ).toEqual([]);
  });
});

describe('the rules on made-up guides', () => {
  const guide = (text: string, file = 'packages/apack-host/CLAUDE.md'): Guide => ({ file, text });
  const known = new Set(['createBus', 'PackRegistry', 'RELOAD_PACK']);
  const tree = treeOf([
    'packages/apack-host/src/bus/bus.ts',
    'packages/apack-host/src/build/discover.ts',
    'packages/apack-host/CLAUDE.md',
    'docs/public-facing/features.md',
    'scripts/chain.ts',
  ]);
  const namesIn = (text: string): string[] => deadNames(guide(text), known).map(({ name, at }) => `${at} ${name}`);
  const pathsOf = (text: string, file?: string): string[] =>
    deadPaths(guide(text, file), tree, (name) => name === 'fe.js').map(({ name }) => name);

  it('report a name of each shape, with its line', () => {
    expect(namesIn('`createBus`\n`createBusMachine()` and `PackBusMachine`\n`STOP_PACK`, `_busMachine`')).toEqual([
      'packages/apack-host/CLAUDE.md:2 createBusMachine',
      'packages/apack-host/CLAUDE.md:2 PackBusMachine',
      'packages/apack-host/CLAUDE.md:3 STOP_PACK',
      'packages/apack-host/CLAUDE.md:3 _busMachine',
    ]);
  });

  it('report a name inside a longer span, and one in a span that wraps', () => {
    expect(
      namesIn('`createBus({ registry: packRegistry })`, `RELOAD_PACK {\n  packVersion }`').map((found) => found.split(' ')[1]),
    ).toEqual(['packRegistry', 'packVersion']);
  });

  it('leave prose, plain words, examples, placeholders and links to another repository alone', () => {
    expect(namesIn('createBusMachine in prose, `apack`, `Pack`, `HTTP`')).toEqual([]);
    expect(namesIn('```ts\nconst goneName = 1;\n```\n\n- an item\n\n  ```ts\n  goneToo();\n  ```\n')).toEqual([]);
    expect(namesIn('`<name>Queries`, `src/x.ts#<camelName>Service`')).toEqual([]);
    expect(namesIn('[`readAhead`](https://github.com/spankyed/apack-terminal/blob/master/src/output.rs)')).toEqual([]);
    expect(namesIn('`/Volumes/My Disk/MigrationRecords/`, `C:\\BuildTools`')).toEqual([]);
  });

  it('report a path from the root, one from the package, and a file name nothing ends in', () => {
    expect(pathsOf('`packages/apack-host/src/bus/machine.ts`, `scripts/gone.ts --all`, `docs/gone.md`')).toEqual([
      'packages/apack-host/src/bus/machine.ts',
      'scripts/gone.ts',
      'docs/gone.md',
    ]);
    expect(pathsOf('`machine.ts`, `bus/machine.ts:12`')).toEqual(['machine.ts', 'bus/machine.ts']);
  });

  it('find a path however the guide spells it', () => {
    expect(pathsOf('`packages/apack-host/src/bus/bus.ts:3-9`, `src/bus/`, `bus/bus.ts#createBus`, `bus.ts`, `./build/discover`')).toEqual(
      [],
    );
    expect(
      pathsOf(
        '`fe.js`, `../../scripts/chain.ts`, `.spec.ts`, `dist/runtime/fe.js`, `packages/apack-host/dist/gone.js`, `and/or`, `scripts/<name>.ts`',
      ),
    ).toEqual([]);
  });

  it('count no name a comment alone still spells, and lose no code to a glob or a URL', () => {
    const code = (text: string, file = 'src/bus.ts'): readonly string[] => wordsOf(withoutComments(text, file)).filter(isCodeName);
    expect(code('/** Was `goneName` */\nconst keptName = 1; // goneToo\n')).toEqual(['keptName']);
    expect(code("glob('src/**/*.ts', keptName); /* goneName */ fetch('https://keptHost', keptToo)")).toEqual([
      'keptName',
      'keptHost',
      'keptToo',
    ]);
    expect(code('# goneName\nrun: keptName\n', 'ci.yml')).toEqual(['keptName']);
  });

  it("take only this repo's directories as its own in a guide for pack authors", () => {
    expect(pathsOf('`src/features/notes/be/system.ts`, `packages/gone/src`', 'docs/public-facing/features.md')).toEqual([
      'packages/gone/src',
    ]);
  });
});
