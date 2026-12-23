/**
 * The CLI's saved sessions, read from disk: it has no command that lists or prints them.
 *
 * Where they are is documented ("Where transcripts are stored"): one JSONL file each,
 * `projects/<project>/<session-id>.jsonl` under the CLI's config folder. What a line holds is not, and changes between
 * versions, so everything here reads the few fields it needs and passes over the rest.
 *
 * A transcript can be many megabytes and `view()` parses it whole, so a caller pages through a long one with `limit`
 * and `offset`.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as readline from 'readline';

import { createLogger } from '@apackdev/sdk/logger';

const logger = createLogger('claude-code-sessions');

// ─── Directory discovery ─────────────────────────────────────────────────────

/** Root of the CLI's config, honouring $CLAUDE_CONFIG_DIR. */
export function configDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

/** The length the CLI cuts a project's folder name at */
const MAX_PROJECT_NAME_LENGTH = 200;

/** A working directory as the CLI names its project's folder: `-` for every character that is no letter or digit */
export function encodeProjectPath(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

/**
 * The folder a working directory's sessions are kept in, whether or not it is there.
 *
 * A name too long is cut and ends in a hash of the path. Which hash is not documented, so such a folder is looked up: by
 * what the cut left of its name, and by the directory its sessions say they ran in, since two can be cut to one name.
 */
async function projectFolder(cwd: string): Promise<string> {
  const projects = path.join(configDir(), 'projects');
  const name = encodeProjectPath(cwd);
  if (name.length <= MAX_PROJECT_NAME_LENGTH) return path.join(projects, name);

  const cutName = name.slice(0, MAX_PROJECT_NAME_LENGTH);
  for (const folder of await fs.promises.readdir(projects).catch(() => [])) {
    if (!folder.startsWith(`${cutName}-`)) continue;
    const found = path.join(projects, folder);
    if ((await folderSessionsRanIn(found)) === cwd) return found;
  }
  return path.join(projects, cutName);
}

/** The working directory the sessions of a project's folder ran in, as the first of them that says has it */
async function folderSessionsRanIn(folder: string): Promise<string | undefined> {
  for (const file of await fs.promises.readdir(folder).catch(() => [])) {
    const cwd = file.endsWith('.jsonl') ? await recordedFolder(path.join(folder, file)) : undefined;
    if (cwd) return cwd;
  }
  return undefined;
}

// ─── Types ───────────────────────────────────────────────────────────────────

export interface SessionInfo {
  id: string;
  file: string;
  cwd?: string;
  title?: string;
  tags?: string[];
  modifiedAt: Date;
  size: number;
  firstMessageAt?: Date;
  lastMessageAt?: Date;
}

/** A line of a session's transcript: what this app reads of one, and whatever else the CLI wrote on it */
export interface SessionTranscriptEntry {
  type?: string;
  uuid?: string;
  message?: { role?: string; content?: unknown; [key: string]: unknown };
  [key: string]: unknown;
}

export interface SessionListOptions {
  /** Working directory whose sessions to list. Defaults to `process.cwd()`. */
  cwd?: string;
  limit?: number;
  offset?: number;
}

export interface SessionViewOptions {
  cwd?: string;
  limit?: number;
  offset?: number;
}

// ─── Internals ────────────────────────────────────────────────────────────────

const CHUNK_SIZE = 4096;

/**
 * A session's title, read from the two ends of its file: the one the user gave it (`customTitle`) before the one the CLI
 * made up (`aiTitle`). Either is a line of its own, added whenever it changes.
 */
async function extractTitle(filePath: string, fileSize: number): Promise<string | undefined> {
  try {
    await using fh = await fs.promises.open(filePath, 'r');
    const headBuf = Buffer.alloc(Math.min(CHUNK_SIZE, fileSize));
    await fh.read(headBuf, 0, headBuf.length, 0);
    const head = headBuf.toString('utf8');

    let tail = head;
    if (fileSize > CHUNK_SIZE) {
      const tailBuf = Buffer.alloc(Math.min(CHUNK_SIZE, fileSize));
      await fh.read(tailBuf, 0, tailBuf.length, fileSize - tailBuf.length);
      tail = tailBuf.toString('utf8');
    }

    // Check tail first (titles are appended), then head
    return (
      extractJsonField(tail, 'customTitle')
      ?? extractJsonField(head, 'customTitle')
      ?? extractJsonField(tail, 'aiTitle')
      ?? extractJsonField(head, 'aiTitle')
    );
  } catch {
    return undefined;
  }
}

/**
 * The folder a session was started in, as its own first entry with one says. The bucket's name can't be read back into
 * a folder (`encodeProjectPath` writes `/`, `-`, `.`, `_` and a space alike)
 */
async function recordedFolder(filePath: string): Promise<string | undefined> {
  const input = fs.createReadStream(filePath, { encoding: 'utf8' });
  try {
    for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
      if (!line.includes('"cwd"')) continue;
      const cwd = folderOf(line);
      if (cwd) return cwd;
    }
  } catch (error) {
    logger.warn('A session could not be read for its folder', { filePath, error: (error as Error).message });
  } finally {
    input.destroy();
  }
  return undefined;
}

function folderOf(line: string): string | undefined {
  try {
    const { cwd } = JSON.parse(line) as SessionTranscriptEntry;
    return typeof cwd === 'string' ? cwd : undefined;
  } catch {
    return undefined;
  }
}

/** Extract a JSON string field value by simple string search (no full parse). */
function extractJsonField(text: string, key: string): string | undefined {
  for (const pattern of [`"${key}":"`, `"${key}": "`]) {
    const idx = text.lastIndexOf(pattern);
    if (idx < 0) continue;
    const start = idx + pattern.length;
    let i = start;
    while (i < text.length) {
      if (text[i] === '\\') {
        i += 2;
        continue;
      }
      if (text[i] === '"') return text.slice(start, i);
      i++;
    }
  }
  return undefined;
}

/** Read all sessions from a bucket directory. `cwd` is stored on each SessionInfo for context. */
async function listBucket(bucketPath: string, cwd?: string): Promise<SessionInfo[]> {
  let files: string[];
  try {
    files = await fs.promises.readdir(bucketPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }

  const jsonl = files.filter((f) => f.endsWith('.jsonl'));
  const infos: SessionInfo[] = [];

  for (const name of jsonl) {
    const file = path.join(bucketPath, name);
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat) continue;
    const id = name.replace(/\.jsonl$/, '');
    const title = await extractTitle(file, stat.size);
    infos.push({
      id,
      file,
      cwd,
      title,
      modifiedAt: stat.mtime,
      size: stat.size,
    });
  }

  return infos;
}

// ─── API ─────────────────────────────────────────────────────────────────────

/** List sessions saved for the given working directory. */
export async function list(opts: SessionListOptions = {}): Promise<SessionInfo[]> {
  const cwd = opts.cwd ?? process.cwd();
  const infos = await listBucket(await projectFolder(cwd), cwd);

  infos.sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime());
  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? infos.length;
  return infos.slice(offset, offset + limit);
}

/** List sessions across ALL project directories. */
export async function listAll(opts: { limit?: number } = {}): Promise<SessionInfo[]> {
  const projectsDir = path.join(configDir(), 'projects');
  let dirents: fs.Dirent[];
  try {
    dirents = await fs.promises.readdir(projectsDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const results: SessionInfo[] = [];
  for (const d of dirents) {
    if (!d.isDirectory()) continue;
    const bucketPath = path.join(projectsDir, d.name);
    let sessions = await listBucket(bucketPath);
    if (opts.limit) {
      sessions.sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime());
      sessions = sessions.slice(0, opts.limit);
    }
    for (const session of sessions) results.push({ ...session, cwd: await recordedFolder(session.file) });
  }

  results.sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime());
  return results;
}

/** Parse a JSONL file directly by path (bypasses cwd→bucket lookup). */
export async function viewByFile(filePath: string, opts: { limit?: number; offset?: number } = {}): Promise<SessionTranscriptEntry[]> {
  const entries: SessionTranscriptEntry[] = [];
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  let lineNum = 0;
  const offset = opts.offset ?? 0;
  const limit = opts.limit;

  for await (const line of rl) {
    if (!line) continue;
    if (lineNum < offset) {
      lineNum++;
      continue;
    }
    if (limit && entries.length >= limit) {
      rl.close();
      break;
    }
    try {
      entries.push(JSON.parse(line));
    } catch {
      entries.push({ type: '__parse_error', raw: line });
    }
    lineNum++;
  }
  return entries;
}

/** Load basic metadata about a single session. */
export async function find(id: string, opts: { cwd?: string } = {}): Promise<SessionInfo | null> {
  assertSafeId(id);
  const cwd = opts.cwd ?? process.cwd();
  const file = path.join(await projectFolder(cwd), `${id}.jsonl`);
  const stat = await fs.promises.stat(file).catch(() => null);
  if (!stat) return null;
  return { id, file, cwd, modifiedAt: stat.mtime, size: stat.size };
}

/** Parse a session's JSONL into an in-memory array of entries. */
export async function view(id: string, opts: SessionViewOptions = {}): Promise<SessionTranscriptEntry[]> {
  assertSafeId(id);
  const cwd = opts.cwd ?? process.cwd();
  const file = path.join(await projectFolder(cwd), `${id}.jsonl`);
  const raw = await fs.promises.readFile(file, 'utf8');
  const lines = raw.split('\n').filter((l) => l.length > 0);
  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? lines.length;
  const slice = lines.slice(offset, offset + limit);

  const entries: SessionTranscriptEntry[] = [];
  for (const line of slice) {
    try {
      entries.push(JSON.parse(line));
    } catch {
      entries.push({ type: '__parse_error', raw: line });
    }
  }
  return entries;
}

// ─── Experimental write operation ────────────────────────────────────────────
//
// A rename writes a line of its own into a session's transcript. What the CLI reads
// back from one is not documented, so a new version can pass it over without a word:
// the `_experimental_` prefix says so where it is called, and its first use logs it.

/** Reject IDs that could escape the project bucket via path traversal. */
function assertSafeId(id: string): void {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error(`Invalid session ID: ${JSON.stringify(id)}`);
  }
}

const _experimentalWarned = new Set<string>();
function warnExperimental(name: string): void {
  if (_experimentalWarned.has(name)) return;
  _experimentalWarned.add(name);
  logger.warn(
    `claudeCode.sessions.${name}() is experimental: the line it adds to a transcript is of no documented format, and a new version of the CLI may not read it. Prefer the CLI's own UI for now.`,
  );
}

/**
 * Rename a session by appending a metadata entry. @experimental
 *
 * @see warnExperimental — logs once per process on first call.
 */
export async function _experimental_rename(id: string, title: string, opts: { cwd?: string } = {}): Promise<void> {
  assertSafeId(id);
  warnExperimental('_experimental_rename');
  await appendMetadata(id, { type: 'metadata', customTitle: title, updatedAt: new Date().toISOString() }, opts);
}

// ─── Internals ───────────────────────────────────────────────────────────────

async function appendMetadata(id: string, entry: Record<string, unknown>, opts: { cwd?: string }): Promise<void> {
  const cwd = opts.cwd ?? process.cwd();
  const file = path.join(await projectFolder(cwd), `${id}.jsonl`);
  await fs.promises.appendFile(file, JSON.stringify(entry) + '\n');
}
