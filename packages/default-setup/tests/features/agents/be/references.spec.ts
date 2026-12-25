// What the user attached to a message, as an agent is told of it.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import { readAttached } from '#features/agents/be/references.ts';
import { addSession } from '#features/agents/be/repository.ts';
import type { ContextReference } from '#features/threads/be/types.ts';
import { create, transact } from '#generated/ears.ts';
import { threadCommands } from '#features/threads/be/repository/index.ts';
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
  it('is a page with what it says', () => {
    const page = create('Document', { title: 'Shopping', content: 'apples' });
    expect(textOf(context('page', page.id()))).toBe('--- Page: Shopping ---\napples\n---');
    expect(textOf(context('page', 'Document-gone', 'Shopping'))).toBe('[Page: Shopping (not found)]');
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

  it('is a folder on disk by where it is', () => {
    const linked = create('Document', { title: 'Linked', path: '/work/linked' });
    expect(textOf(context('page', linked.id()))).toBe('[Folder: Linked → /work/linked]');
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
