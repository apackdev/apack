import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { test, expect, type AppDriver } from '@apackdev/tools/testing';

interface PagingWindow {
  applicationState: {
    system: {
      child(of: { ref: string }, name: string): { ref: string };
      read(of: { ref: string }): { data: Record<string, unknown> } | undefined;
      send(to: { ref: string }, event: Record<string, unknown>): void;
    };
  };
}

/** Two threads of a hundred messages, two pages each. A message holds every kind of block, and says which it is and where it ends */
function richThreads(name: string) {
  const start = 1_700_000_000_000;
  return Array.from({ length: 2 }, (_, thread) => ({
    id: `Thread-paging-${name}-${thread}`,
    topic: `Fixture ${thread}`,
    instructions: '',
    status: 'Backlog',
    tags: [],
    shortCode: '',
    timestamp: start + thread * 1_000_000,
    linkedThreads: [],
    artifacts: [],
    messages: Array.from({ length: 100 }, (_, message) => ({
      sender: message % 2 === 0 ? 'user' : 'assistant',
      timestamp: start + thread * 1_000_000 + message * 1_000,
      text:
        (message % 4 === 0 ? '/plan\n\n' : '')
        + `Fixture thread ${thread} message ${message}. ${'Synthetic representative message body. '.repeat(50).trimEnd()}`
        + `\n\n## Rich heading\n\n**bold** and *emphasis*\n\n> quoted content\n\n- first\n- second\n\n1. numbered\n2. next`
        + `\n\n| Name | Value |\n| --- | --- |\n| alpha | beta |\n\n\`\`\`js\nconst value = "safe <text>"\n\`\`\``
        + `\n\n[Related thread](apack-ref://thread/Thread-paging-${name}-${thread})\n\nRich end ${thread}/${message}.`,
    })),
  }));
}

const rows = (page: Page) => page.locator('[data-message-id]');
const older = (page: Page) => page.getByRole('button', { name: 'Load older messages', exact: true });

async function prepare(app: AppDriver, name: string) {
  const threads = richThreads(name);
  const directory = mkdtempSync(path.join(tmpdir(), 'apack-paging-'));
  try {
    writeFileSync(path.join(directory, 'exported-threads.json'), JSON.stringify({ version: 2, threads }));
    await app.navigate('default-setup/threads');
    const imported = await app.ask('default-setup/threads', 'import', { directory });
    expect(imported).toEqual({ ok: true, value: { count: threads.length, errors: [] } });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  return threads.map((thread) => thread.id);
}

async function open(app: AppDriver, page: Page, threadId: string, fixtureIndex = 0) {
  await app.sendEvent({ type: 'SEND_TO_SURFACE', surface: 'default-setup/threads', events: [{ type: 'OPEN_THREAD_CHAT', threadId }] });
  await page.waitForFunction((id) => {
    const sys = (window as unknown as PagingWindow).applicationState.system;
    const chat = sys.read(sys.child({ ref: 'default-setup/threads' }, 'activeChat'))?.data as
      | { currentThread?: { id: string } }
      | undefined;
    return chat?.currentThread?.id === id;
  }, threadId);
  await expectRows(page, 50, 50, fixtureIndex);
  // A viewport baseline taken during the message's entrance translation is not a reading position.
  await page.evaluate(async () => {
    await Promise.all(
      Array.from(document.querySelectorAll('[data-message-id]'))
        .flatMap((row) => row.getAnimations())
        .map((animation) => animation.finished),
    );
  });
  await frames(page);
}

async function frames(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function expectRows(page: Page, first: number, count: number, fixtureIndex = 0) {
  // Observe readiness in the renderer instead of adding a tracing snapshot for every external poll.
  await page.waitForFunction(
    ({ first, count, fixtureIndex }) => {
      const elements = Array.from(document.querySelectorAll('[data-message-id]'));
      return (
        elements.length === count
        && new Set(elements.map((row) => row.getAttribute('data-message-id'))).size === count
        && elements.every((row, offset) => {
          const text = row.querySelector('.tiptap-body')?.textContent ?? '';
          const match = text.match(/Fixture thread (\d+) message (\d+)\./);
          return (
            match?.[1] === String(fixtureIndex)
            && Number(match[2]) === first + offset
            && text.includes(`Rich end ${fixtureIndex}/${first + offset}.`)
            && row.getClientRects().length > 0
          );
        })
      );
    },
    { first, count, fixtureIndex },
  );
}

function measureAnchor(row: Element, scrollToTop: boolean) {
  const container = row.closest<HTMLElement>('.overflow-y-auto')!;
  if (scrollToTop) container.scrollTop = 0;
  const rect = row.getBoundingClientRect();
  return {
    id: row.getAttribute('data-message-id')!,
    top: rect.top,
    height: rect.height,
    scrollTop: container.scrollTop,
    scrollHeight: container.scrollHeight,
    clientHeight: container.clientHeight,
    containerTop: container.getBoundingClientRect().top,
    fonts: document.fonts.status,
    transform: getComputedStyle(row).transform,
  };
}

async function restoreAnchor(page: Page, anchor: ReturnType<typeof measureAnchor>, info: TestInfo) {
  const row = page.locator(`[data-message-id="${anchor.id}"]`);
  try {
    await frames(page);
    await expect.poll(() => row.evaluate((row, top) => Math.abs(row.getBoundingClientRect().top - top), anchor.top)).toBeLessThan(3);
  } finally {
    await info.attach('anchor-geometry', {
      body: Buffer.from(JSON.stringify({ before: anchor, after: await row.evaluate(measureAnchor, false) })),
      contentType: 'application/json',
    });
  }
}

test.beforeEach(async ({ appPage }) => {
  await appPage.context().tracing.start({ screenshots: true, snapshots: true, sources: true });
});

test.afterEach(async ({ appPage }, info) => {
  const failed = info.status !== info.expectedStatus;
  const trace = info.outputPath('paging-browser-trace.zip');
  await appPage.context().tracing.stop(failed ? { path: trace } : {});
  if (!failed) return;
  await info.attach('paging-browser-trace', { path: trace, contentType: 'application/zip' });
  await info.attach('paging-window', { body: await appPage.screenshot(), contentType: 'image/png' });
  const state = await appPage.evaluate(() => {
    const sys = (window as unknown as PagingWindow).applicationState.system;
    const context = (sys.read(sys.child({ ref: 'default-setup/threads' }, 'activeChat'))?.data ?? {}) as {
      currentThread?: { id: string };
      messageIds?: string[];
      chatLimit?: number;
      messagePagination?: unknown;
      focusMessage?: unknown;
    };
    const row = document.querySelector('[data-message-id]');
    const container = row?.closest<HTMLElement>('.overflow-y-auto');
    return {
      thread: context.currentThread?.id,
      ids: context.messageIds,
      limit: context.chatLimit,
      pagination: context.messagePagination,
      focus: context.focusMessage,
      scrollTop: container?.scrollTop,
      scrollHeight: container?.scrollHeight,
      renderedIds: Array.from(document.querySelectorAll('[data-message-id]'), (row) => row.getAttribute('data-message-id')),
    };
  });
  await info.attach('paging-state', { body: Buffer.from(JSON.stringify(state)), contentType: 'application/json' });
});

test('manual paging prepends complete rows without moving the reading position', async ({ app, appPage }, info) => {
  const [thread] = await prepare(app, 'manual');
  await open(app, appPage, thread);
  await expect(older(appPage)).toHaveCount(1);
  const anchor = await rows(appPage).last().evaluate(measureAnchor, false);
  // A normal Playwright click scrolls the button into view, exercising automatic paging first.
  await older(appPage).evaluate((button: HTMLButtonElement) => button.click());
  await expectRows(appPage, 0, 100);
  await restoreAnchor(appPage, anchor, info);
  await expect(older(appPage)).toHaveCount(0);
});

test('scrolling to the top automatically prepends one page and preserves its anchor', async ({ app, appPage }, info) => {
  const [thread] = await prepare(app, 'automatic');
  await open(app, appPage, thread);
  const anchor = await rows(appPage).first().evaluate(measureAnchor, true);
  await expectRows(appPage, 0, 100);
  await restoreAnchor(appPage, anchor, info);
  await expect(older(appPage)).toHaveCount(0);
});

test('a conversation read at its end stays there when another surface takes room from the chat', async ({ app, appPage }) => {
  const [thread] = await prepare(app, 'smaller');
  await open(app, appPage, thread);
  const box = () =>
    rows(appPage)
      .last()
      .evaluate((row) => {
        const { clientHeight, scrollHeight, scrollTop } = row.closest<HTMLElement>('.overflow-y-auto')!;
        return { height: clientHeight, below: scrollHeight - scrollTop - clientHeight };
      });
  await app.sendEvent({ type: 'MAXIMIZE_CHAT' });
  await expect.poll(async () => (await box()).height).toBeGreaterThan(400);
  const { height } = await box();
  await app.navigate('default-setup/pages');
  await expect.poll(async () => (await box()).height).toBeLessThan(height - 100);
  await expect.poll(async () => (await box()).below).toBeLessThan(2);
});

test('cross-thread search focus survives paging for loaded and older targets', async ({ app, appPage }) => {
  const [thread, other] = await prepare(app, 'focus');
  await open(app, appPage, thread);
  const loadedId = await rows(appPage).first().getAttribute('data-message-id');
  await older(appPage).evaluate((button: HTMLButtonElement) => button.click());
  await expectRows(appPage, 0, 100);
  const oldestId = await rows(appPage).first().getAttribute('data-message-id');
  for (const messageId of [loadedId, oldestId]) {
    await open(app, appPage, other, 1);
    await appPage.evaluate(
      ({ threadId, messageId }) => {
        const sys = (window as unknown as PagingWindow).applicationState.system;
        sys.send(sys.child({ ref: 'default-setup/threads' }, 'activeChat'), { type: 'OPEN_MESSAGE', threadId, messageId });
      },
      { threadId: thread, messageId: messageId! },
    );
    const target = appPage.locator(`[data-message-id="${messageId}"]`);
    await expect(target).toHaveClass(/focused/);
    await expect(target).toBeInViewport({ ratio: 1 });
    await appPage.waitForFunction(() => {
      const sys = (window as unknown as PagingWindow).applicationState.system;
      const chat = sys.read(sys.child({ ref: 'default-setup/threads' }, 'activeChat'))?.data as { focusMessage?: unknown } | undefined;
      return !chat?.focusMessage;
    });
    await frames(appPage);
    // Exercise paging at the focused position without scrolling the target away ourselves.
    await target.evaluate((row) => row.closest('.overflow-y-auto')!.dispatchEvent(new Event('scroll')));
    await expectRows(appPage, 0, 100);
    await frames(appPage);
    await expect(target).toBeInViewport({ ratio: 1 });
  }
});
