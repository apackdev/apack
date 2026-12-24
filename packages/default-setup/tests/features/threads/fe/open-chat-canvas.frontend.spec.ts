// What was made in the open thread, beside its chat, and its session with its agent: the latest that was made is looked at
// until another is chosen
import { leaveNothing, openThreads, thread } from '../../../_support/threads-window.ts';
import { settles } from '@apackdev/sdk/testing';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import Canvas from '#features/threads/fe/canvas/agent/canvas.vue';
import chrome from '#features/threads/fe/chrome.ts';
import { addSession } from '#features/agents/be/repository.ts';
import { chatCommands, threadCommands } from '#features/threads/be/repository/index.ts';
import { transact } from '#generated/ears.ts';
import { button } from '../../../_support/page.ts';

afterEach(leaveNothing);

/** What the panel says of a session that the thread's first message begins */
const TO_COME = 'The session starts with your first message';

const make = (threadId: ReturnType<typeof thread>, title: string) =>
  chatCommands.createArtifact({ threadId, artifactType: 'text', title, content: `What ${title} says` }).artifactId;

/** Those that are listed, with which is looked at */
const listed = () =>
  Array.from(document.querySelectorAll('nav[aria-label="Artifacts"] button'), (one) => [
    one.textContent?.trim(),
    one.getAttribute('aria-current') === 'true',
  ]);
const shows = (expected: [string, boolean][], text: string) =>
  settles(() => {
    expect(listed()).toEqual(expected);
    expect(document.body.textContent).toContain(text);
  });

it.each([{ inline: false }, { inline: true }])('has what was made in the thread, inline: $inline', async (props) => {
  const id = thread('Release');
  make(id, 'Plan');
  await openThreads(Canvas, props);
  await shows(
    [
      ['Session', false],
      ['Plan', true],
    ],
    'What Plan says',
  );

  make(id, 'Notes');
  await shows(
    [
      ['Session', false],
      ['Notes', true],
      ['Plan', false],
    ],
    'What Notes says',
  );
  button('Plan').click();
  await shows(
    [
      ['Session', false],
      ['Notes', false],
      ['Plan', true],
    ],
    'What Plan says',
  );
});

it('has the one that is looked at in view: as the list appears, and when another is made or chosen', async () => {
  const brought = vi.spyOn(Element.prototype, 'scrollIntoView');
  onTestFinished(() => brought.mockRestore());
  const last = () => (brought.mock.contexts.at(-1) as Element | undefined)?.textContent?.trim();
  const id = thread('Release');
  make(id, 'Plan');
  await openThreads(Canvas, { inline: true });
  await settles(() => expect(last()).toBe('Plan'));
  make(id, 'Notes');
  await settles(() => expect(last()).toBe('Notes'));
  button('Session').click();
  await settles(() => expect(last()).toBe('Session'));
});

it('goes with the thread that is opened', async () => {
  const other = thread('Other');
  make(other, 'Plan');
  thread('Release', { lastVisitedTimestamp: 100 });
  const { send } = await openThreads(Canvas);
  await shows([['Session', true]], TO_COME);
  send({ type: 'OPEN_THREAD_CHAT', threadId: other });
  await shows(
    [
      ['Session', false],
      ['Plan', true],
    ],
    'What Plan says',
  );
});

it('has the name of the thread whose tab is up in its breadcrumb, for as long as there is one', async () => {
  const other = thread('Other');
  thread('Release', { lastVisitedTimestamp: 100 });
  const { send, shell } = await openThreads(Canvas);
  const { breadcrumb } = chrome.states!.dashboard as { breadcrumb: (of: object) => { label: string } };
  const says = (label: string) => settles(() => expect(breadcrumb(shell.readSurface('threads')).label).toBe(label));
  send({ type: 'VIEW_DASHBOARD' });
  await says('Release');
  send({ type: 'OPEN_THREAD_CHAT', threadId: other });
  await says('Other');
  transact(() => threadCommands.update(other, { topic: 'Another' }));
  await says('Another');
  send({ type: 'CLOSE_ACTIVE_TAB' });
  await says('Release');
  send({ type: 'CLOSE_ACTIVE_TAB' });
  await says('Artifacts');
});

describe('the session with its agent', () => {
  const folder = '/projects/release';
  const begin = (threadId: ReturnType<typeof thread>) => addSession({ thread: threadId, provider: 'claude-code', cwd: folder });

  it('is looked at by itself where nothing else was made, and stands before what is made then', async () => {
    const id = thread('Release');
    await openThreads(Canvas);
    await shows([['Session', true]], TO_COME);
    begin(id);
    await shows([['Session', true]], folder);

    make(id, 'Plan');
    await shows(
      [
        ['Session', false],
        ['Plan', true],
      ],
      'What Plan says',
    );
  });

  it('can be looked at beside what was made, until something new is', async () => {
    const id = thread('Release');
    begin(id);
    const plan = make(id, 'Plan');
    await openThreads(Canvas, { inline: true });
    await shows(
      [
        ['Session', false],
        ['Plan', true],
      ],
      'What Plan says',
    );
    button('Session').click();
    await shows(
      [
        ['Session', true],
        ['Plan', false],
      ],
      folder,
    );
    chatCommands.updateArtifact(plan, { title: 'The plan' });
    await shows(
      [
        ['Session', true],
        ['The plan', false],
      ],
      folder,
    );
    make(id, 'Notes');
    await shows(
      [
        ['Session', false],
        ['Notes', true],
        ['The plan', false],
      ],
      'What Notes says',
    );
  });

  it('is the one of the thread that is up', async () => {
    const other = thread('Other');
    begin(other);
    thread('Release', { lastVisitedTimestamp: 100 });
    const { send } = await openThreads(Canvas);
    await shows([['Session', true]], TO_COME);
    send({ type: 'OPEN_THREAD_CHAT', threadId: other });
    await shows([['Session', true]], folder);
  });
});
