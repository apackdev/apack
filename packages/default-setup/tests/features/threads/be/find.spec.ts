// What the search finds in the threads: by name, by short code, and by what was said in them. Matching and ranking what was
// said are elmdb's (its text specs) and the builder's (EARS' `tests/engine/search.spec.ts`, in elmdb).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startApp, type TestApp } from '@apackdev/tools/testing/harness';
import type { ThreadHit } from '#features/threads/be/find.ts';
import { threadCommands, threadQueries, chatCommands } from '#features/threads/be/repository/index.ts';
import { snippetOf } from '#features/threads/be/repository/search.ts';

let app: TestApp;
beforeEach(async () => {
  app = await startApp({ systems: ['threads'] });
  // An hour later with every thread and message, so that each is after the one before it
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 1), toFake: ['Date'] });
});
afterEach(() => void vi.useRealTimers());

const later = () => void vi.setSystemTime(Date.now() + 3_600_000);

function thread(topic: string, archived = false) {
  later();
  const { id } = threadCommands.create({ topic, instructions: '' });
  if (archived) threadCommands.update(id, { archived });
  return { id, code: threadQueries.byId(id)!.shortCode };
}

function say(threadId: ReturnType<typeof thread>['id'], text: string) {
  later();
  return chatCommands.addMessage({ threadId, text, sender: 'user' }).id;
}

async function find(text: string, limit = 20) {
  const outcome = await app.ask('threads', 'search', { text, limit });
  if (!outcome.ok) throw new Error(outcome.failure.message);
  return outcome.value as ThreadHit[];
}
const titles = (hits: readonly ThreadHit[]) => hits.map(({ title }) => title);

/** What is marked in the line under a hit's title */
const marked = ({ detail = '', detailMarks = [] }: ThreadHit) => detailMarks.map(([from, to]) => detail.slice(from, to));

describe('the search over threads', () => {
  it('finds a thread by the words of its name in any order, those that are put away last', async () => {
    thread('Put the deploy off', true);
    const old = thread('Deploy on Friday');
    thread('Holiday');
    thread('The Friday deploy');

    expect(titles(await find('deploy'))).toEqual(['The Friday deploy', 'Deploy on Friday', 'Put the deploy off']);
    const [, hit] = await find('fri DEPLOY');
    expect(hit).toEqual({
      id: old.id,
      title: 'Deploy on Friday',
      detail: `${old.code} · Backlog`,
      open: { type: 'OPEN_THREAD_CHAT', threadId: old.id },
    });
    expect((await find('put deploy'))[0]?.detail).toContain('Archived');
  });

  it('finds a thread by its short code, before every other that has it in its name', async () => {
    const meant = thread('Meant');
    thread(`After ${meant.code}`);
    expect(titles(await find(meant.code.toLowerCase()))).toEqual(['Meant', `After ${meant.code}`]);
  });

  it('puts the thread that is named just so before those used after it', async () => {
    for (const name of ['Part 1', 'Part 21', 'Part 12']) thread(name);
    expect(titles(await find(' part 1 '))).toEqual(['Part 1', 'Part 12', 'Part 21']);
  });

  it('finds what was said, the newer first, each to be opened at the message', async () => {
    const [older, newer] = [thread('Older work'), thread('Newer work')];
    say(older.id, 'the deploy failed on the database');
    const said = say(newer.id, 'retrying the deploy');
    chatCommands.createMarkerMessage({ threadId: newer.id, text: 'deploy summary' });

    const hits = await find('deplo');
    expect(titles(hits), 'and no mark of where a conversation was made shorter').toEqual(['Newer work', 'Older work']);
    expect(hits[0]).toMatchObject({ id: said, open: { type: 'OPEN_MESSAGE', threadId: newer.id, messageId: said } });
    expect(hits[0]?.detail).toMatch(/\d{4} · retrying the deploy$/);
    expect(hits.map(marked)).toEqual([['deploy'], ['deploy']]);
  });

  it('shows the words around what was found in a long message', async () => {
    say(thread('Long').id, `${'before '.repeat(60)}deploy${' after'.repeat(60)}`);
    const [hit] = await find('deploy');
    expect(hit?.detail).toMatch(/ · ….*deploy.*…$/);
    expect(marked(hit!)).toEqual(['deploy']);
  });

  it('shows what was said in one line, as it reads, and what was found marked in that', async () => {
    const { id } = thread('Plan');
    say(id, 'See [The deploy](apack-ref://page/Document-deploy)\n\n&nbsp;\n\n2\\. Deploy at 1 &lt; 2');
    say(id, '**Done.** The deploy is in `on_deploy`:\n\n- the **deploy**');
    const [answer, question] = await find('deploy');
    expect(question?.detail).toMatch(/ · See The deploy 2\. Deploy at 1 < 2$/);
    expect(marked(question!)).toEqual(['deploy', 'Deploy']);
    expect(answer?.detail).toMatch(/ · Done\. The deploy is in on_deploy: the deploy$/);
    expect(marked(answer!)[0]).toBe('deploy');
  });

  it('leaves room for what was said where a word is in more names than there is room for', async () => {
    for (let at = 1; at <= 6; at++) say(thread(`Deploy ${at}`).id, `deploy number ${at}`);
    const kinds = async (limit: number) => (await find('deploy', limit)).map(({ open }) => open.type === 'OPEN_MESSAGE');
    expect(await kinds(4)).toEqual([false, false, true, true]);
    expect(await kinds(20), 'and shows all there is where there is room').toHaveLength(12);
  });

  it('answers no words with the threads used last, without those that are put away', async () => {
    const first = thread('First');
    thread('Second');
    thread('Away', true);
    say(first.id, 'something new');
    expect(titles(await find('  ', 2))).toEqual(['First', 'Second']);
    expect(titles(await find('', 1))).toEqual(['First']);
  });
});

describe('a snippet', () => {
  it('starts a little before its first mark and keeps the marks inside it, a cut one cut', () => {
    const text = `${'a'.repeat(100)} match ${'b'.repeat(300)}`;
    const { snippet, marks, clippedStart, clippedEnd } = snippetOf(text, [
      [101, 106],
      [170, 400],
    ]);
    expect([clippedStart, clippedEnd]).toEqual([true, true]);
    expect(snippet.slice(marks[0]![0], marks[0]![1])).toBe('match');
    expect(marks[1]![1]).toBe(snippet.length);
  });

  it('is the whole text when it is short', () => {
    expect(snippetOf('a deploy', [[2, 8]])).toEqual({ snippet: 'a deploy', marks: [[2, 8]], clippedStart: false, clippedEnd: false });
  });
});
