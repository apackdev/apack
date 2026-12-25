// The Logs page: which lines are asked for, how each is shown, and what a person can do with them
import type { DeveloperFeature, LogLine, LogPage, LogRequest } from '@apackdev/host/fe';
import type { FeatureAsks, ViewsOf } from '@apackdev/sdk/define';
import { byRole, fakePrompts, mount, press, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LogsPage from '@/views/developer/logs/LogsPage.vue';
import { fakeFeature } from '../../../_support/feature.ts';

const NOW = Date.UTC(2026, 11, 23, 12, 0, 0);
const line = (id: string, more: Partial<LogLine> = {}): LogLine => ({
  id,
  at: NOW,
  level: 'info',
  source: 'flows',
  message: `Line ${id}`,
  run: 'b',
  ...more,
});

/** Every line there is, the newest first */
let held: LogLine[];
/** A line as it comes from the backend, which is another object each time */
let sent: (line: LogLine) => LogLine;
let problem: string | undefined;
let feature: ReturnType<typeof start>;
let prompts: ReturnType<typeof fakePrompts>;
let copied: string[];
let stop: () => void;

/** Finds as the backend does, as far as a case needs it: by level, by one word, by source and by time */
function find({ limit, levels, text, hidden = [], after }: LogRequest): LogPage {
  if (problem) throw new Error(problem);
  const since = held.filter(({ at }) => after === undefined || at! > after);
  const found = since.filter(
    ({ level, message, source }) => (levels?.includes(level) ?? true) && message.includes(text ?? '') && !hidden.includes(source ?? ''),
  );
  return {
    file: '/logs/app-events.log',
    lines: found.slice(0, limit).map(sent),
    matching: found.length,
    levels: { error: 1, warn: 0, info: 1_200, debug: 0 },
    sources: [...new Set(held.map(({ source }) => source!))].map((name) => ({ name, lines: 1 })),
    total: since.length,
  };
}
const start = () => fakeFeature<ViewsOf<DeveloperFeature>, FeatureAsks<DeveloperFeature>>({ views: { log: find } });

const showItemInFolder = vi.fn();
const bridge = Object.getOwnPropertyDescriptor(window, 'electronAPI');

beforeEach(() => {
  localStorage.clear();
  held = [line('3', { level: 'error', message: 'It broke here' }), line('2'), line('1', { run: 'a', source: 'link' })];
  sent = (line) => ({ ...line });
  problem = undefined;
  copied = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });
  Object.defineProperty(window, 'electronAPI', { configurable: true, value: { shell: { showItemInFolder } } });
  prompts = fakePrompts();
  feature = start();
  stop = startFeTestRuntime({ client: feature.client, prompts });
});
afterEach(() => {
  unmountAll();
  stop();
  vi.useRealTimers();
  if (bridge) Object.defineProperty(window, 'electronAPI', bridge);
  else Reflect.deleteProperty(window, 'electronAPI');
});

async function logs() {
  const root = await mount(LogsPage);
  await settle();
  const lines = () => [...root.querySelectorAll<HTMLElement>('[data-row]')];
  return {
    root,
    lines,
    messages: () => lines().map((row) => row.querySelector('p')!.textContent!.trim()),
    text: () => root.textContent!.replace(/\s+/g, ' '),
  };
}
const asked = () => feature.read.log as LogRequest;
const choose = async (role: string, name: string) => {
  byRole(role, name).click();
  await settle();
};
async function look(text: string) {
  const box = byRole('searchbox', 'Search the log') as HTMLInputElement;
  box.value = text;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  await vi.waitFor(() => expect(asked().text ?? '').toBe(text.trim()));
  await settle();
}
const menuFor = async (row: HTMLElement) => {
  row.firstElementChild!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
};

describe('the lines shown', () => {
  it('are the newest of the log that is chosen, as they come, without what the app says of each message', async () => {
    const { messages } = await logs();
    expect(asked()).toEqual({ log: 'app', limit: 300, hidden: ['app-events'] });
    expect(messages()).toEqual(['It broke here', 'Line 2', 'Line 1']);
    held = [line('4'), ...held];
    feature.changed();
    await settle();
    expect(messages()[0]).toBe('Line 4');
    await choose('radio', 'Main process');
    expect(asked().log).toBe('main');
  });

  it('are drawn once: when another comes in, those that are there are not drawn again', async () => {
    const drawn = new Set<string>();
    sent = (line) => ({
      ...line,
      get message() {
        drawn.add(line.id);
        return line.message;
      },
    });
    await logs();
    expect([...drawn]).toEqual(['3', '2', '1']);
    drawn.clear();
    held = [line('4'), ...held];
    feature.changed();
    await settle();
    // Tab leads to the first line, which was another one before
    expect(drawn).toEqual(new Set(['4', '3']));
  });

  it('are found by words, which are marked, and by level, each with how many there are', async () => {
    const { root, messages } = await logs();
    await look('broke');
    expect(messages()).toEqual(['It broke here']);
    expect([...root.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual(['broke']);
    await look('source:flows');
    expect([...root.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual([]);

    await look('');
    await choose('radio', 'Errors 1');
    expect(asked().levels).toEqual(['error']);
    expect(messages()).toEqual(['It broke here']);
    byRole('radio', 'All 1,201');
  });

  it('grow with a scroll to their end, as long as there are more', async () => {
    held = Array.from({ length: 320 }, (_, at) => line(String(at)));
    const { root, lines, text } = await logs();
    expect(lines()).toHaveLength(300);
    expect(text()).toContain('Showing the newest 300 of 320 lines');
    const scroll = async () => {
      root.querySelector('ol')!.parentElement!.dispatchEvent(new Event('scroll'));
      await settle();
    };
    await scroll();
    expect([asked().limit, lines().length]).toEqual([1_000, 320]);
    await scroll();
    expect(asked().limit, 'there are no more').toBe(1_000);
    // Another search starts from its newest again
    await look('Line');
    expect(asked().limit).toBe(300);
  });

  it('say where the app was started', async () => {
    const { root } = await logs();
    const rows = [...root.querySelectorAll('ol > li')].map((row) => (row.hasAttribute('data-row') ? 'line' : row.textContent!.trim()));
    expect(rows).toEqual(['line', 'line', 'apack restarted', 'line']);
  });

  it('are only those from now on once the page is cleared, until the earlier ones are asked for', async () => {
    const { messages, text } = await logs();
    await choose('button', 'Clear');
    expect(messages()).toEqual([]);
    expect(text()).toContain('No new log lines');
    held = [line('4', { at: Date.now() + 1_000 }), ...held];
    feature.changed();
    await settle();
    expect(messages()).toEqual(['Line 4']);
    await choose('button', 'Show earlier lines');
    expect(messages()).toHaveLength(4);
  });
});

describe('without lines', () => {
  it('says why, and leads back to all of them', async () => {
    const { text, messages } = await logs();
    await choose('button', 'Clear');
    held = [line('4', { at: Date.now() + 1_000 }), ...held];
    await look('nothing like it');
    await choose('radio', 'Warnings 0');
    expect(text()).toContain('Nothing matches “nothing like it”');
    await choose('button', 'Show all lines');
    expect(messages()).toHaveLength(4);
    expect((byRole('searchbox', 'Search the log') as HTMLInputElement).value).toBe('');
    await choose('radio', 'Warnings 0');
    expect(text()).toContain('No matching lines');
  });

  it('says that all of them are left out', async () => {
    held = [line('1', { source: 'app-events' })];
    const { text, messages } = await logs();
    expect(text()).toContain('All lines are hidden');
    await choose('button', 'Show all sources');
    expect(messages()).toEqual(['Line 1']);
  });

  it('says that nothing was logged, or why the log cannot be read', async () => {
    held = [];
    expect((await logs()).text()).toContain('No log lines yet');
    unmountAll();
    problem = 'It has no folder for its logs';
    expect((await logs()).text()).toContain('It has no folder for its logs');
  });
});

describe('a line', () => {
  it('opens on a press, to what was logged with it', async () => {
    held = [
      line('2', { data: { depth: 3 }, stack: 'Error: no\n    at here', size: 90_000 }),
      line('1', { isPartial: true, at: undefined }),
    ];
    const { lines } = await logs();
    lines()[0]!.querySelector('p')!.click();
    await settle();
    expect(lines()[0]!.textContent).toMatch(/at here[\s\S]*depth[\s\S]*90,000 characters/);
    // The arrow at its end is what the keyboard has, and the arrows go from line to line
    lines()[0]!.querySelector('button')!.focus();
    await press('ArrowDown');
    await press('Enter');
    expect(lines()[1]!.textContent).toContain('The rest of this line is missing');
    await press('Enter');
    expect(lines()[1]!.textContent).not.toContain('The rest of this line is missing');
  });

  it('stays as it is when text in it was marked', async () => {
    const { lines } = await logs();
    const message = lines()[0]!.querySelector('p')!;
    window.getSelection()!.selectAllChildren(message);
    message.click();
    await settle();
    expect(lines()[0]!.querySelector('button')!.getAttribute('aria-expanded')).toBe('false');
    window.getSelection()!.removeAllRanges();
  });

  it('stays open when others come before it', async () => {
    const { lines } = await logs();
    lines()[1]!.querySelector('p')!.click();
    held = [line('4'), ...held];
    feature.changed();
    await settle();
    expect(lines().map((row) => row.querySelector('button')!.getAttribute('aria-expanded'))).toEqual(['false', 'false', 'true', 'false']);
  });

  it('is copied from its menu, and with the others as the file has them', async () => {
    held[1] = line('2', { data: { depth: 3 }, stack: 'at here' });
    const { lines } = await logs();
    await menuFor(lines()[1]!);
    await choose('menuitem', 'Copy line');
    expect(copied).toEqual(['2026-12-23T12:00:00.000Z INFO [flows] Line 2\n{\n  "depth": 3\n}\nat here']);
    await menuFor(lines()[1]!);
    await choose('menuitem', 'Copy as JSON');
    const { run, ...said } = held[1]!;
    expect(JSON.parse(copied.pop()!), 'but for which line of the page it is').toEqual({
      ...said,
      run,
      id: undefined,
      at: '2026-12-23T12:00:00.000Z',
    });
    await choose('button', 'Copy');
    expect(copied[1]!.split('\n').filter((text) => text.startsWith('2026'))).toEqual([
      '2026-12-23T12:00:00.000Z INFO [link] Line 1',
      '2026-12-23T12:00:00.000Z INFO [flows] Line 2',
      '2026-12-23T12:00:00.000Z ERROR [flows] It broke here',
    ]);
    expect(prompts.notices.map(({ title }) => title)).toEqual(['Copied the line', 'Copied the line as JSON', 'Copied 3 lines']);
  });

  it('is what its menu copies, though others come in while that is open', async () => {
    const { lines } = await logs();
    await menuFor(lines()[1]!);
    held = [line('4'), ...held];
    feature.changed();
    await settle();
    expect(lines()).toHaveLength(4);
    await choose('menuitem', 'Copy line');
    expect(copied).toEqual(['2026-12-23T12:00:00.000Z INFO [flows] Line 2']);
  });

  it('has its source left out for good from its menu, or shown alone', async () => {
    const { lines, messages } = await logs();
    await menuFor(lines()[2]!);
    await choose('menuitem', 'Hide link');
    expect(messages()).toEqual(['It broke here', 'Line 2']);
    unmountAll();
    await logs();
    expect(asked().hidden, 'the next time too').toEqual(['app-events', 'link']);
    byRole('button', '2 hidden');
    await menuFor(document.querySelector<HTMLElement>('[data-row]')!);
    byRole('menuitem', 'Show only flows').click();
    await vi.waitFor(() => expect(asked().text).toBe('source:"flows"'));
  });
});

it('leads to the file', async () => {
  await logs();
  byRole('button', 'Show log file').click();
  expect(showItemInFolder).toHaveBeenCalledWith('/logs/app-events.log');
});
