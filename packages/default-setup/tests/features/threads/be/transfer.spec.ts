// Threads out to a folder and in from one: what comes along, what is left as it is, and what a file from elsewhere can not do.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { beforeEach, expect, it, onTestFinished } from 'vitest';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import type { IdOf } from '@apackdev/sdk/define';
import { transact, update } from '#generated/ears.ts';
import { startApp } from '@apackdev/tools/testing/harness';
import { codexModes } from '#features/agents/be/providers/codex/settings.ts';
import { addSession, removeThreadRows } from '#features/agents/be/repository.ts';
import { agentViews } from '#features/agents/be/views.ts';
import { listArtifacts, readArtifact } from '#features/threads/be/artifacts.ts';
import { exportThreads } from '#features/threads/be/export-threads.ts';
import { importThreads } from '#features/threads/be/import-threads.ts';
import { chatCommands, chatQueries, threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import type { ThreadLinkRelation } from '#features/threads/be/types.ts';

let folder: string;

beforeEach(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'threads-'));
  onTestFinished(() => fs.rmSync(folder, { recursive: true, force: true }));
  await startApp({ systems: ['threads'] });
});

const thread = (topic: string, linkedThreads: Array<[ThreadLinkRelation, IdOf]> = []): IdOf =>
  threadCommands.create({ topic, instructions: '', linkedThreads: linkedThreads.map(([relation, id]) => ({ relation, id })) }).id;
const remove = (...ids: IdOf[]) => transact(() => ids.forEach(threadCommands.delete));
const written = () => path.dirname(exportThreads(folder).filePath);
const takeIn = (from: string) => transact(() => importThreads(from));
const topics = () => threadQueries.all().map(({ topic }) => topic);
const linksOf = (id: IdOf) => threadQueries.linkedThreads(id).map(({ relation, topic }) => `${relation} ${topic}`);

/** Changes the threads that were written to a folder, as somebody else's file would have them */
function rewritten(from: string, change: (file: { version: number; threads: Array<Record<string, unknown>> }) => void): string {
  const file = path.join(from, 'exported-threads.json');
  const held = JSON.parse(fs.readFileSync(file, 'utf8'));
  change(held);
  fs.writeFileSync(file, JSON.stringify(held));
  return from;
}

/** A picture of an entity, by the address a text shows it with */
function picture(owner: string, name: string): string {
  const place = path.join(resolveAppEnvironment().appDir, 'media', owner);
  fs.mkdirSync(place, { recursive: true });
  onTestFinished(() => fs.rmSync(place, { recursive: true, force: true }));
  fs.writeFileSync(path.join(place, name), name);
  return `media://${owner}/${name}`;
}
const pictureAt = (address: string) =>
  fs.readFileSync(path.join(resolveAppEnvironment().appDir, 'media', address.slice('media://'.length)), 'utf8');

it('brings back all that was said and made in a thread, as it was', () => {
  const id = thread('Tides');
  const said = { threadId: id, sender: 'user', timestamp: 1000 } as const;
  transact(() => {
    threadCommands.update(id, { instructions: `![](${picture(id, 'chart.png')})`, status: 'Done', pinned: true });
    update(id, { agent: 'codex' });
    const shot = picture('Message-1', 'shot.png');
    chatCommands.addMessage({ ...said, text: `Look: ![](${shot})`, references: { images: [{ url: shot, name: 'a shot' }] } });
    const { artifactId } = chatCommands.createArtifact({ threadId: id, artifactType: 'diff', title: 'Changes', content: { files: [] } });
    const entry = { id: 'tool-1', tool: 'Bash', kind: 'run', summary: 'make', status: 'ok', details: { output: 'made' } };
    const artifactRef = { artifactId, label: '1 file' };
    const tools = { type: 'tool-activity', props: { state: 'done', entries: [entry], artifactRef } };
    chatCommands.addMessage({ ...said, sender: 'assistant', text: 'Done', timestamp: 2000, blocks: [tools] });
    const aside = { autoHide: true, asUser: true, asideText: 'Answered — A choice', responseTimestamp: 3500 };
    const request = { type: 'request', props: { request: { kind: 'question' }, closed: true } };
    chatCommands.addMessage({ ...said, sender: 'assistant', text: 'Which?', timestamp: 3000, blocks: [request], ...aside });
    chatCommands.addMessage({ ...said, text: '/pr2md 1', timestamp: 4000, isCommand: true, command: 'pr2md' });
  });
  const pictures = ({ text, references }: { text: string; references?: { images?: Array<{ url: string }> } }) =>
    [text, ...(references?.images ?? []).map(({ url }) => url)].flatMap((shown) => shown.match(/media:[^)]+/g) ?? []);
  /** The thread as a person sees it, but for what each row is called */
  const seen = () => {
    const { shortCode: _, updatedAt: __, timestamp: ___, ...held } = threadQueries.byId(id)!;
    const messages = threadQueries.messages(id).map((message) => {
      const { id: ____, updatedAt: _____, blocks: ______, references, text, ...rest } = message;
      const blocks = chatQueries.blocksForCopy(message.id).map(({ type, props: { blockId: _______, ...props } }) => ({ type, props }));
      const names = references?.images?.map(({ name }) => name);
      return { ...rest, text: text.replace(/media:[^)]+/, 'picture'), names, blocks, shows: pictures(message).map(pictureAt) };
    });
    const artifacts = listArtifacts(id).map((artifact) => readArtifact(artifact.id as IdOf));
    return { held, messages, artifacts, about: pictures({ text: held.instructions }).map(pictureAt) };
  };
  const before = seen();
  expect(before).toMatchObject({ about: ['chart.png'], messages: [{ shows: ['shot.png', 'shot.png'] }, {}, {}, {}] });

  const from = written();
  transact(() => threadCommands.update(id, { pinned: false }));
  remove(id);
  for (const owner of [id, 'Message-1']) fs.rmSync(path.join(resolveAppEnvironment().appDir, 'media', owner), { recursive: true });
  expect(takeIn(from)).toEqual({ created: 1, errors: [] });
  expect(seen()).toEqual(before);
});

it.each([
  ['plan', 'plan'],
  ['ask', 'ask'],
  // Whoever wrote the file has no say in that
  ['auto', 'edits'],
  ['everything', 'edits'],
])('has its agent be in the mode that it was in, but in none that asks about less than new threads do: %s', (mode, its) => {
  const id = thread('Tides');
  transact(() => {
    update(id, { agent: 'codex' });
    addSession({ thread: id, provider: 'codex', settings: { ...codexModes.find((each) => each.id === mode)!.settings } });
  });
  const from = written();
  transact(() => removeThreadRows(id));
  remove(id);
  expect(takeIn(from)).toEqual({ created: 1, errors: [] });
  expect(agentViews.chosen({ threadId: id }).mode).toBe(its);
});

it('links a thread that comes in to those that are still there, and leaves these as they are', () => {
  const [parent, source] = [thread('Parent'), thread('Source')];
  const child = thread('Child', [['blocks', source]]);
  const fork = thread('Fork');
  transact(() => {
    threadCommands.setParent(parent, [child]);
    threadCommands.linkFork(source, fork);
  });
  const from = written();
  remove(child, source);
  transact(() => threadCommands.update(parent, { topic: 'Renamed' }));

  const left = ['"Parent" is already in apack, so it was skipped', '"Fork" is already in apack, so it was skipped'];
  expect(takeIn(from)).toEqual({ created: 2, errors: left });
  expect(topics().toSorted()).toEqual(['Child', 'Fork', 'Renamed', 'Source']);
  expect([linksOf(parent), linksOf(child)]).toEqual([['parent_of Child'], ['blocks Source']]);
  expect(threadCommands.forkCount(source)).toBe(1);

  expect(takeIn(from)).toMatchObject({ created: 0 });
  expect([linksOf(parent), threadCommands.forkCount(source)], 'nothing is linked twice').toEqual([['parent_of Child'], 1]);
});

it('says what a thread was linked to that is not among them, and leaves out what this app has no name for', () => {
  const [one, other] = [thread('One'), thread('Other')];
  transact(() => threadCommands.addLinks(one, [{ relation: 'duplicates', id: other }]));
  const from = rewritten(written(), ({ threads }) => {
    const [first] = threads.splice(0, 2);
    const links = [...(first.linkedThreads as object[]), { relation: 'likes', shortCode: first.shortCode }];
    threads.push({ ...first, status: 'Nowhere', tags: ['nobody'], linkedThreads: links, forkedFrom: 'THR-900' });
  });
  const { shortCode } = threadQueries.byId(other)!;
  remove(one, other);
  expect(takeIn(from)).toEqual({
    created: 1,
    errors: [
      `"One" was linked to ${shortCode}, which isn't in this export`,
      '"One": "likes" isn\'t a kind of thread link (parent_of, blocks, duplicates)',
      '"One" was linked to THR-900, which isn\'t in this export',
    ],
  });
  expect(threadQueries.byId(one)).toMatchObject({ status: 'Backlog', tags: [] });
});

it('takes in nothing of a thread that can not be taken in whole, and the others as they are', () => {
  const [good, bad] = [thread('Good'), thread('Bad')];
  transact(() => chatCommands.addMessage({ threadId: bad, text: 'Hello', sender: 'user' }));
  const from = rewritten(written(), ({ threads }) => {
    const messages = threads.find(({ topic }) => topic === 'Bad')!.messages as object[];
    messages.push({ ...messages[0], sender: 'nobody' });
    // Its pictures would be written to a folder of that name
    threads.push({ ...threads[0], id: '../..', topic: 'Astray' });
  });
  remove(good, bad);
  const why = [/^Couldn't import "Bad": Invalid sender/, /^Couldn't import "Astray": "\.\.\/\.\." isn't a valid ID/];
  expect(takeIn(from)).toEqual({ created: 1, errors: why.map((words) => expect.stringMatching(words)) });
  expect(topics()).toEqual(['Good']);
});

it.each([
  ['nothing', () => undefined, "There's no exported-threads.json"],
  ['what is no JSON', () => '{', "Couldn't read exported-threads.json"],
  ['what holds no threads', () => '{}', 'exported-threads.json has no threads'],
  ['what holds something else', () => '{"version":1,"threads":[null]}', 'exported-threads.json has no threads'],
  ['threads of another version', () => '{"version":2,"threads":[]}', 'a different version of apack'],
])('takes in %s, and says so', (_, content, why) => {
  const text = content();
  if (text !== undefined) fs.writeFileSync(path.join(folder, 'exported-threads.json'), text);
  expect(takeIn(folder)).toEqual({ created: 0, errors: [expect.stringContaining(why)] });
});
