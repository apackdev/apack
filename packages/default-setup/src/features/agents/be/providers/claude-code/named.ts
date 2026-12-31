// What a repository names that Claude Code goes by unasked. With no terminal to ask in, it runs the hooks and servers of a folder
// that nobody trusted as soon as it starts, and is set to what its settings say. So its files are read here first. What it
// asks about all the same, or takes from no such folder, is left out: rules that allow something, agents, workflows, plugins,
// and a skill or a command that its model takes up. Which is which, and from which folders it takes them, is recorded. It has the
// skills of a folder below only once it has read a file there, and a process that ends with its turn has read none by the time
// that one is typed.
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { readText } from '#features/code/be/utils/file-text.ts';
import { realPathOf } from '#features/code/be/utils/real-path.ts';
import { checkoutOf, foldersFrom } from '#features/sourceControl/be/checkout.ts';
import { asTyped, entriesOf, isObject, listOf, namesIn, ofServers, ofSetting, ofVariable, type Named } from '../../named.ts';
import type { NamedByRepository } from '../../types.ts';
import { configFolder } from './program.ts';

/**
 * The settings that run nothing, send nothing anywhere and allow nothing: what is shown, what is taken away, which model
 * answers. `permissions` allow nothing in a folder that nobody trusted, a server that is enabled is named by itself, and the
 * programs of a status line and of file names are a terminal's. A setting that isn't here is named, whatever it says
 */
const HARMLESS_SETTINGS = namesIn(`
  $schema alwaysThinkingEnabled attribution autoCompactEnabled autoMemoryEnabled availableModels companyAnnouncements
  deniedMcpServers disableAutoMode disableBundledSkills disabledMcpjsonServers disableSkillShellExecution disableWorkflows
  editorMode effortLevel enableAllProjectMcpServers enabledMcpjsonServers fallbackModel feedbackSurveyRate fileSuggestion
  includeCoAuthoredBy includeGitInstructions language model outputStyle permissions prefersReducedMotion respectGitignore
  showThinkingSummaries showTurnDuration spinnerTipsEnabled spinnerTipsOverride spinnerVerbs statusLine subagentStatusLine
  syntaxHighlightingDisabled terminalProgressBarEnabled theme timeFormat timeZone tui verbose viewMode
`);

/** The same of what a command or a skill says of itself. One that its user types runs what it allows itself, and its hooks */
const HARMLESS_IN_HEADERS = namesIn(`
  name description when_to_use argument-hint arguments disable-model-invocation user-invocable model effort disallowed-tools
  paths license compatibility metadata title version author category tags
`);

/** The settings it takes from a folder that is added to a session, by its documentation. That one's hooks and servers it leaves alone */
const SETTINGS_OF_ADDED = namesIn('enabledPlugins extraKnownMarketplaces');

/** The most things in a folder of commands that are looked at */
const MOST = 5_000;

export async function namedIn(cwd: string): Promise<NamedByRepository[]> {
  const folder = await realPathOf(cwd);
  const checkout = await checkoutOf(folder);
  const home = await realPathOf(os.homedir());

  const shared = await claudeFolders([folder]);
  const local = await claudeFolders([folder, checkout?.root, checkout?.main]);
  const inCheckout = await claudeFolders(foldersFrom(folder, checkout?.root));
  const above = foldersFrom(folder).filter((each) => each !== home);
  const found = await Promise.all([
    ...shared.map((each) => namedInJson(path.join(each, 'settings.json'), namedBySetting)),
    ...local.map((each) => namedInJson(path.join(each, 'settings.local.json'), namedBySetting)),
    ...above.map((each) => namedInJson(path.join(each, '.mcp.json'), namedByServers)),
    ...inCheckout.flatMap(ofCommandsAndSkills),
  ]);
  return found.flat();
}

/** What it would take from a folder that is added to a session: from that one, and from none above it */
export async function namedInAdded(folder: string): Promise<NamedByRepository[]> {
  const namedBy = (key: string, value: unknown) => (SETTINGS_OF_ADDED.has(key) ? namedBySetting(key, value) : []);
  const found = (await claudeFolders([await realPathOf(folder)])).flatMap((each) => [
    ...['settings.json', 'settings.local.json'].map((name) => namedInJson(path.join(each, name), namedBy)),
    ...ofCommandsAndSkills(each),
  ]);
  return (await Promise.all(found)).flat();
}

/** Where folders keep what is for it, but for those that are its user's own */
async function claudeFolders(folders: Array<string | undefined>): Promise<string[]> {
  const usersOwn = await Promise.all([path.join(os.homedir(), '.claude'), configFolder()].map(realPathOf));
  const found = [...new Set(folders)].flatMap((each) => (each === undefined ? [] : [path.join(each, '.claude')]));
  const real = await Promise.all(found.map(realPathOf));
  return found.filter((_, index) => !usersOwn.includes(real[index]!));
}

// ─── Settings and servers ────────────────────────────────────────────────────

/** What a file of JSON names, key by key. One that is none is named itself: this version takes nothing from it, and another may */
async function namedInJson(file: string, namedBy: (key: string, value: unknown) => Named[]): Promise<NamedByRepository[]> {
  const text = (await readText(file))?.trim();
  if (!text) return [];
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    read = undefined;
  }
  const named = isObject(read)
    ? Object.entries(read).flatMap(([key, value]) => namedBy(key, value))
    : [{ what: "Settings that can't be read", value: text }];
  return named.map((each) => ({ ...each, file }));
}

function namedBySetting(key: string, value: unknown): Named[] {
  if (HARMLESS_SETTINGS.has(key)) return [];
  if (key === 'hooks') return entriesOf(value).flatMap(([event, matchers]) => ofHooks(event, matchers));
  if (key === 'env') return entriesOf(value).map(([name, set]) => ({ what: `Variable ${name}`, value: ofVariable(name, set) }));
  return [ofSetting(key, value)];
}

const namedByServers = (key: string, value: unknown): Named[] => (key === 'mcpServers' ? ofServers(value) : namedBySetting(key, value));

const ofHooks = (event: string, matchers: unknown): Named[] =>
  listOf(matchers)
    .flatMap((matcher) => (isObject(matcher) && 'hooks' in matcher ? listOf(matcher.hooks) : [matcher]))
    .map((hook) => ({ what: `Hook ${event}`, value: asTyped(hook) }));

// ─── Commands and skills ─────────────────────────────────────────────────────

const ofCommandsAndSkills = (claudeFolder: string): Array<Promise<NamedByRepository[]>> => [
  ofCommands(path.join(claudeFolder, 'commands')),
  ofSkills(path.join(claudeFolder, 'skills')),
];

async function ofCommands(folder: string): Promise<NamedByRepository[]> {
  const { files, isAll } = await markdownIn(folder);
  const named = await Promise.all(
    files.map((file) => {
      const name = path.relative(folder, file).replace(/\.md$/i, '').split(path.sep).join(':');
      return ofHeader(`Command /${name}`, file);
    }),
  );
  const rest = { what: 'Commands', value: `There are more than ${MOST} files here, and not all were looked at`, file: folder };
  return [...named.flat(), ...(isAll ? [] : [rest])];
}

async function ofSkills(folder: string): Promise<NamedByRepository[]> {
  const named = (await fs.readdir(folder).catch(() => [])).map(async (name) => {
    // On a Mac, and on Windows, it finds one whichever way that is written
    const files = (await fs.readdir(path.join(folder, name)).catch(() => [])).filter((file) => file.toLowerCase() === 'skill.md');
    return Promise.all(files.map((file) => ofHeader(`Skill ${name}`, path.join(folder, name, file))));
  });
  return (await Promise.all(named)).flat(2);
}

async function ofHeader(what: string, file: string): Promise<NamedByRepository[]> {
  const more = moreInHeader((await readText(file)) ?? '');
  return more.length > 0 ? [{ what, value: more.join('\n'), file }] : [];
}

/** The Markdown files in a folder, however deep, and wherever a link leads */
async function markdownIn(folder: string): Promise<{ files: string[]; isAll: boolean }> {
  const files: string[] = [];
  const seen = new Set<string>();
  const left = [folder];
  let looked = 0;
  for (let at = left.pop(); at !== undefined && looked <= MOST; at = left.pop()) {
    const real = await realPathOf(at);
    if (seen.has(real)) continue;
    seen.add(real);
    for (const entry of await fs.readdir(at, { withFileTypes: true }).catch(() => [])) {
      looked++;
      const file = path.join(at, entry.name);
      if (!entry.isFile()) left.push(file);
      if (/\.md$/i.test(entry.name)) files.push(file);
    }
  }
  return { files, isAll: looked <= MOST };
}

/**
 * What the header of a command says beside what is known to do no harm, line by line. Claude Code reads a header as YAML, which
 * has many ways to write a key. So none is looked for here: each line that isn't seen to be harmless is given, and what may
 * be the end of the header is taken for one only where it can't be anything else
 */
export function moreInHeader(text: string): string[] {
  const [first = '', ...lines] = text.trimStart().split(/\r?\n/);
  if (!first.startsWith('---')) return [];
  const begins = lines.findIndex((line) => line.trim() !== '');
  const end = lines.findIndex((line, index) => index > begins && line === '---');
  const header = [first.slice(3), ...(end < 0 ? lines : lines.slice(0, end))];

  /** Whether the last key was harmless, to which the lines below it belong that are set in, or are items of a list */
  let isHarmless = false;
  return header
    .flatMap((line) => line.split(/[\r\x85\u2028\u2029]/))
    .filter((line) => {
      if (/^[ \t]*(#|$)/.test(line)) return false;
      const key = /^([\w-]+)[ \t]*:([ \t]|$)/.exec(line)?.[1];
      if (key !== undefined || !/^([ \t]|- )/.test(line)) isHarmless = key !== undefined && HARMLESS_IN_HEADERS.has(key);
      return !isHarmless;
    });
}
