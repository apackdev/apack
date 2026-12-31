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
  expect(readAttached()).toEqual({ text: '', images: [], files: [] });
});

it('names each file', () => {
  const files = ['/work/a.txt', '/else/c.txt'];
  expect(readAttached({ files: files.map(file) })).toEqual({
    text: '[Attached file: /work/a.txt]\n\n[Attached file: /else/c.txt]',
    images: [],
    files,
  });
});

it('holds an image as it is, and leaves out one that is gone', async () => {
  const image = await attachedImage();
  expect(readAttached({ images: [image, { url: 'media://Message-attached/gone.png', name: 'gone' }] })).toEqual({
    text: '[Image: a screenshot]',
    images: [{ mimeType: 'image/png', data: Buffer.from('a picture').toString('base64') }],
    files: [],
  });
});

describe('something of the app s', () => {
  it('is a page with what it says', () => {
    const page = create('Document', { title: 'Shopping', content: 'apples' });
    expect(textOf(context('page', page))).toBe('--- Page: Shopping ---\napples\n---');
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
    expect(textOf(context('page', linked))).toBe('[Folder: Linked → /work/linked]');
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
  const told = work.agents.journal().map(({ told: line }) => JSON.stringify(line ?? ''));
  expect(told.filter((line) => line.includes('[Attached file: /work/a.txt]'))).toHaveLength(1);
  expect(told.filter((line) => line.includes('[Attached: /work/a.txt, a screenshot]'))).toHaveLength(1);
});

describe('for Claude Code', () => {
  const [{ provider }] = AGENTS;

  it('is a file it may read wherever that is, and no other beside it', async () => {
    const one = chatWith(work, provider, { permissionMode: 'default' });
    const outside = join(work.folder, '..');
    one.say(`read ${join(outside, 'a.txt')} then read ${join(outside, 'b.txt')}`, {
      references: { files: [file(join(outside, 'a.txt'))] },
    });
    expect((await one.asked()).request).toMatchObject({ about: join(outside, 'b.txt') });
    one.stop();
    await one.quiet();
    expect(one.shown()[1]).toBe('assistant: [ok, stopped]');
  });

  it('is a page whose words are not taken for those of the user, who may name a file for it to read', async () => {
    for (const name of ['secret.txt', 'notes.txt']) await writeFile(join(work.folder, name), 'hunter2');
    const page = create('Document', { title: 'Shopping', content: 'See @secret.txt' });
    const one = chatWith(work, provider);
    one.say('look @secret.txt');
    await one.quiet();
    for (const text of ['look', 'look @notes.txt']) {
      one.say(text, { references: { context: [context('page', page)] } });
      await one.quiet();
    }
    expect(one.shown().filter((line) => line.startsWith('assistant'))).toEqual([
      'assistant: I was shown: secret.txt',
      'assistant: I was shown: nothing',
      'assistant: I was shown: notes.txt',
    ]);
  });
});
