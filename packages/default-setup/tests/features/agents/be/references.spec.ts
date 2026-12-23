// What the user attached to a message, as an agent is told of it.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { readAttached } from '#features/agents/be/references.ts';
import { addSession } from '#features/agents/be/repository.ts';
import type { ContextReference } from '#features/threads/be/types.ts';
import { transact } from '#generated/ears.ts';
import { noteCommands } from '../../../../src/features/notes/be/repository/index.ts';
import { threadCommands } from '../../../../src/features/threads/be/repository/index.ts';
import { libraryCommands } from '../../../../src/features/library/be/repository/index.ts';
import { agentsAtWork } from './_support/agents-at-work.ts';
import { AGENTS, chatWith } from './_support/chats.ts';

const work = agentsAtWork();

/** An image where the app keeps those the user attaches */
async function attachedImage(content = 'a picture') {
  const owner = 'Message-attached';
  const folder = join(resolveAppEnvironment().appDir, 'media', owner);
  await mkdir(folder, { recursive: true });
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  await writeFile(join(folder, 'shot.png'), content);
  return { url: `media://${owner}/shot.png`, name: 'a screenshot' };
}

const file = (path: string) => ({ path, name: 'a file', typeLabel: 'TXT', isImage: false });
const context = (refType: ContextReference['refType'], refId: string, label = 'It') => ({ refType, refId, label }) as ContextReference;
const textOf = (...references: ContextReference[]) => readAttached({ context: references }).text;

it('is nothing for a message that comes with nothing', () => {
  expect(readAttached()).toEqual({ text: '', images: [], dirs: [] });
});

it('names each file, and opens the folders they are in, but never a whole disk', () => {
  const files = ['/work/a.txt', '/work/b.txt', '/else/c.txt', '/top.txt'].map(file);
  expect(readAttached({ files })).toEqual({
    text: ['/work/a.txt', '/work/b.txt', '/else/c.txt', '/top.txt'].map((path) => `[Attached file: ${path}]`).join('\n\n'),
    images: [],
    dirs: ['/work', '/else'],
  });
});

it('holds an image as it is, and leaves out one that is gone', async () => {
  const image = await attachedImage();
  expect(readAttached({ images: [image, { url: 'media://Message-attached/gone.png', name: 'gone' }] })).toEqual({
    text: '[Image: a screenshot]',
    images: [{ mimeType: 'image/png', data: Buffer.from('a picture').toString('base64') }],
    dirs: [],
  });
});

describe('something of the app s', () => {
  it('is a note with what it says', () => {
    const note = noteCommands.create({ title: 'Shopping', content: 'apples' });
    expect(textOf(context('note', note.id))).toBe('--- Note: Shopping ---\napples\n---');
    expect(textOf(context('note', 'Note-gone', 'Shopping'))).toBe('[Note: Shopping (not found)]');
  });

  it('is a thread with the sessions agents have of it', () => {
    const thread = transact(() => {
      const { id } = threadCommands.create({ topic: 'The other one', instructions: '' });
      addSession({ thread: id, provider: 'codex', ref: 'abc' });
      addSession({ thread: id, provider: 'claude-code' });
      return id;
    });
    expect(textOf(context('thread', thread))).toBe('[Thread: The other one (codex session abc)]');
    expect(textOf(context('thread', 'Thread-gone', 'The other one'))).toBe('[Thread: The other one (not found)]');
  });

  it('is a document with its text', () => {
    const { id } = libraryCommands.createDocument('Guide', [{ type: 'markdown', text: 'Read me' }], []);
    expect(textOf(context('document', id, 'Guide'))).toBe('--- Doc: Guide ---\nRead me\n---');
    expect(textOf(context('document', 'Document-gone', 'Guide'))).toBe('[Library doc: Guide (not found)]');
  });

  it('is a folder by where it is on disk', async () => {
    const onDisk = await mkdtemp(join(tmpdir(), 'linked-'));
    onTestFinished(() => rm(onDisk, { recursive: true, force: true }));
    const linked = libraryCommands.createSymlinkCollection('Linked', onDisk).id;
    expect(textOf(context('folder', linked, 'Linked'))).toBe(`[Library folder: Linked → ${onDisk}]`);
    const own = libraryCommands.createCollection('Own', undefined, undefined).id;
    expect(textOf(context('folder', own, 'Own'))).toBe(`[Library folder: Own (id: ${own})]`);
  });
});

it.each(AGENTS.map(({ provider }) => [provider.name, provider] as const))('comes with what is said to %s', async (_, provider) => {
  const one = chatWith(work, provider);
  one.say('look then recall', { references: { images: [await attachedImage()], files: [file('/work/a.txt')] } });
  await one.quiet();
  expect(one.shown().at(-1)).toContain('I was shown: image/png of 9 bytes');
  const other = AGENTS.find((agent) => agent.provider !== provider)!.provider;
  // The other one reads of it later, by name
  one.say('say hello', { agent: other.id });
  await one.quiet();
  const told = work.fakes.journal().map(({ told: line }) => JSON.stringify(line ?? ''));
  expect(told.filter((line) => line.includes('[Attached file: /work/a.txt]'))).toHaveLength(1);
  expect(told.filter((line) => line.includes('[Attached: /work/a.txt, a screenshot]'))).toHaveLength(1);
});
