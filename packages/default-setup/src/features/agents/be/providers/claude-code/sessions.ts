// Claude Code's sessions, read from where it keeps them: a file of JSON lines each, in a folder named after the one the
// session was started in. The CLI has no command that lists them, or says what is in one.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { decodeNdjson } from '#features/code/be/utils/ndjson.ts';
import { realPathOf } from '#features/code/be/utils/real-path.ts';
import { eachAtMost } from '../../at-most.ts';
import type { SessionAt, SessionSummary, SessionTranscript } from '../../provider.ts';
import { nameFrom } from '../../session-name.ts';
import { configFolder } from './program.ts';
import { textOf } from './tools.ts';

/** A line of a session's file, as far as it is read here. The CLI writes more kinds, and more on each */
interface SessionLine {
  type?: string;
  subtype?: string;
  uuid?: string;
  cwd?: string;
  timestamp?: string;
  message?: { role?: string; model?: string; content?: unknown };
  /** It began no turn: it was said above the next message, and its model is given it with that */
  queueTranscriptOnly?: boolean;
  /** What it is of, where the user did not say it */
  origin?: { kind?: string };
  /** Said by an agent that the session's own started */
  isSidechain?: boolean;
  /** Written by the CLI for the model, and nothing the user said */
  isMeta?: boolean;
  isCompactSummary?: boolean;
}

/** How much of a file's start and end is looked through for its title, which the CLI writes again as it goes */
const TITLE_BYTES = 4096;

/** What a session is found by */
type SessionPlace = Pick<SessionAt, 'ref' | 'cwd'>;

/** Whether the CLI still has the session, which it finds by the folder it is started in */
export async function hasSession({ ref, cwd }: SessionPlace): Promise<boolean> {
  return (await fileAt(path.join(await folderFor(cwd), `${ref}.jsonl`))) !== undefined;
}

/** A line of a session, by what the session calls it */
export interface LoadedLine {
  uuid: string;
  /** Its model said it. What the CLI says in the model's place is none */
  isReply: boolean;
}

/** What the session still loads, in order: what was said before it was compacted, it no longer does. Nothing where it is gone */
export async function loadedOf({ ref, cwd }: SessionPlace): Promise<LoadedLine[]> {
  let loaded: LoadedLine[] = [];
  try {
    for await (const { type, subtype, uuid, isSidechain, message } of linesOf(path.join(await folderFor(cwd), `${ref}.jsonl`))) {
      if (subtype === 'compact_boundary') loaded = [];
      else if (uuid && !isSidechain) loaded.push({ uuid, isReply: type === 'assistant' && message?.model !== '<synthetic>' });
    }
  } catch {
    return [];
  }
  return loaded;
}

export async function listSessions({ cwd, limit }: { cwd?: string; limit: number }): Promise<SessionSummary[]> {
  const folders = cwd === undefined ? await subfolders() : [await folderFor(cwd)];
  const files = (await Promise.all(folders.map(sessionFiles))).flat().sort((a, b) => b.updatedAt - a.updatedAt);
  return eachAtMost(8, files.slice(0, limit), summaryOf);
}

export async function readSession(ref: string): Promise<SessionTranscript | undefined> {
  const file = await findFile(ref);
  if (!file) return undefined;
  const turns: SessionTranscript['turns'] = [];
  /** What was said above the message that comes next */
  let above: string[] = [];
  /** The one that answered last. What the CLI says in the model's place is of none */
  let model: string | undefined;
  for await (const line of linesOf(file.path)) {
    const { type, uuid = '', message, timestamp } = line;
    if (line.isSidechain || line.isMeta || line.isCompactSummary) continue;
    const text = textOf(message?.content);
    if (isOfUser(line) && text) {
      if (line.queueTranscriptOnly) {
        above.push(text);
        continue;
      }
      const user = [...above, asSaid(text)].join('\n\n');
      above = [];
      turns.push({ ref: `${uuid}/`, user, reply: '', ...(timestamp && { at: Date.parse(timestamp) }) });
    }
    const turn = turns.at(-1);
    if (type !== 'assistant' || !turn) continue;
    if (message?.model !== '<synthetic>') model = message?.model ?? model;
    turn.ref = `${turn.ref.split('/')[0]}/${uuid}`;
    if (text) turn.reply = turn.reply ? `${turn.reply}\n\n${text}` : text;
  }
  return { ...(await summaryOf(file)), ...(model && { model }), turns };
}

export async function renameSession(ref: string, title: string): Promise<void> {
  const file = await findFile(ref);
  if (!file) throw new Error('Claude Code no longer has this session');
  const line = { type: 'metadata', customTitle: title, updatedAt: new Date().toISOString() };
  await fs.promises.appendFile(file.path, `${JSON.stringify(line)}\n`);
}

// ─── Where they are ──────────────────────────────────────────────────────────

interface SessionFile {
  ref: string;
  path: string;
  size: number;
  updatedAt: number;
}

const projectsFolder = () => path.join(configFolder(), 'projects');

/** How much of a path the CLI keeps in the name of its folder */
const NAME_LENGTH = 200;

/**
 * The folder the CLI keeps the sessions of `cwd` in, there or not: the path that it really has, past any link, as a name. A
 * longer one is cut and ends in a hash the CLI's documentation says nothing of, so that folder is found by where its sessions
 * say they were started.
 */
async function folderFor(cwd: string): Promise<string> {
  const real = await realPathOf(cwd);
  const name = real.replace(/[^a-zA-Z0-9]/g, '-');
  const kept = name.slice(0, NAME_LENGTH);
  if (kept !== name) {
    for (const folder of await subfolders()) {
      if (path.basename(folder).startsWith(`${kept}-`) && (await startFolderIn(folder)) === real) return folder;
    }
  }
  return path.join(projectsFolder(), kept);
}

/** Where the sessions of a folder were started, by the first of them that says it */
async function startFolderIn(folder: string): Promise<string | undefined> {
  for (const file of await sessionFiles(folder)) {
    const { cwd } = await summaryOf(file);
    if (cwd) return cwd;
  }
  return undefined;
}

async function subfolders(): Promise<string[]> {
  const entries = await fs.promises.readdir(projectsFolder(), { withFileTypes: true }).catch(orNone);
  return entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(projectsFolder(), entry.name));
}

async function sessionFiles(folder: string): Promise<SessionFile[]> {
  const names = await fs.promises.readdir(folder).catch(orNone);
  const files = names.filter((name) => name.endsWith('.jsonl')).map((name) => fileAt(path.join(folder, name)));
  return (await Promise.all(files)).filter((file) => file !== undefined);
}

/** The session's file, whichever folder it is in */
async function findFile(ref: string): Promise<SessionFile | undefined> {
  // It becomes part of a path, and may have been typed
  if (!/^[\w-]+$/.test(ref)) return undefined;
  const files = await Promise.all((await subfolders()).map((folder) => fileAt(path.join(folder, `${ref}.jsonl`))));
  return files.find((file) => file !== undefined);
}

async function fileAt(file: string): Promise<SessionFile | undefined> {
  const stat = await fs.promises.stat(file).catch(() => undefined);
  return stat && { ref: path.basename(file, '.jsonl'), path: file, size: stat.size, updatedAt: stat.mtimeMs };
}

function orNone(error: NodeJS.ErrnoException): never[] {
  if (error.code === 'ENOENT') return [];
  throw error;
}

// ─── What is in them ─────────────────────────────────────────────────────────

/**
 * Whether a line has something that the user said. The CLI writes others in their name: what a tool answered, which has no text
 * on it, that a turn was stopped, and what came of something that went on in the background
 */
const isOfUser = ({ type, message, origin }: SessionLine): boolean =>
  type === 'user' && origin?.kind !== 'task-notification' && !textOf(message?.content).startsWith('[Request interrupted by user');

/** A message as the user said it. Of one that called a command, the CLI keeps the name and the words after it each in a tag */
function asSaid(text: string): string {
  if (!/^<command-(name|message)>/.test(text)) return text;
  const [name, words] = ['name', 'args'].map((tag) => new RegExp(`<command-${tag}>([^]*)</command-${tag}>`).exec(text)?.[1]);
  return [name, words].filter(Boolean).join(' ');
}

/** A session's lines. One that is no JSON is the one the CLI was writing as it was ended */
async function* linesOf(file: string): AsyncGenerator<SessionLine> {
  for await (const line of decodeNdjson(fs.createReadStream(file))) if (line.ok) yield line.value as SessionLine;
}

/** What a list says of a session. Its folder is on its lines: the name of the one it is in can't be read back to it */
async function summaryOf({ ref, path: file, size, updatedAt }: SessionFile): Promise<SessionSummary> {
  let cwd: string | undefined;
  let title = await titleIn(file, size);
  for await (const line of linesOf(file)) {
    cwd ??= line.cwd;
    if (isOfUser(line) && !line.isMeta && !line.queueTranscriptOnly) title ||= nameFrom(asSaid(textOf(line.message?.content)));
    if (cwd && title) break;
  }
  return { ref, title: title || `Session ${ref.slice(0, 8)}`, cwd, updatedAt };
}

/** The title the user gave it, or else the one the CLI made up: the last of each that the file's end or start has */
async function titleIn(file: string, size: number): Promise<string | undefined> {
  await using handle = await fs.promises.open(file, 'r');
  const read = async (from: number) => {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(TITLE_BYTES), 0, TITLE_BYTES, from);
    return buffer.toString('utf8', 0, bytesRead);
  };
  const [start, end] = await Promise.all([read(0), read(Math.max(0, size - TITLE_BYTES))]);
  return lastValue(end, 'customTitle') ?? lastValue(start, 'customTitle') ?? lastValue(end, 'aiTitle') ?? lastValue(start, 'aiTitle');
}

/** The last string a piece of JSON lines gives `field`, which need not have whole lines at its ends */
function lastValue(text: string, field: string): string | undefined {
  const last = [...text.matchAll(new RegExp(`"${field}":\\s*("(?:[^"\\\\]|\\\\.)*")`, 'g'))].at(-1);
  return last && (JSON.parse(last[1]) as string);
}
