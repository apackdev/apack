// The pool: which session each terminal is drawn from, where it is mounted, and what a host is told.
//
// A window draws a terminal with a view of its session. What is this module's own is the bookkeeping
// around that view (one for a terminal however many hosts show it in turn, a new one when the shell under
// a terminal is replaced, a size the broker is told once it has settled), and that is what these drive, over a
// stand-in that records what a real view would have been asked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionNumber } from '@apackdev/sdk/fe';
import { startFeTestRuntime } from '@apackdev/sdk/testing';
// oxlint-disable-next-line apack/terminal-view -- the one module that imports it is what this tests
import type { CommandRecord } from '@apackdev/terminal-view';

vi.mock('@apackdev/terminal-view', async () => (await import('../_support/terminal-view.ts')).viewModule());

const { views, lastView, sources, connections, broker, settled, fakeStream, WireError } = await import('../_support/terminal-view.ts');
type FakeStream = ReturnType<typeof fakeStream>;
const { terminalInfo } = await import('../_support/terminal-host.ts');
const { terminalPool, loadDrawing, RESIZE_SETTLE_MS, viewSettingsOf } = await import('#features/code/fe/utils/terminal-pool.ts');
await loadDrawing();

let stopRuntime: (() => void) | undefined;
let next = 0;
const made: string[] = [];
/** A terminal of this case's own: the pool is a module singleton, so two cases must not share one */
function terminal(fields: Parameters<typeof terminalInfo>[1] = {}) {
  const info = terminalInfo(`pool-${(next += 1)}`, fields);
  made.push(info.id);
  return info;
}
const host = () => document.body.appendChild(document.createElement('div'));
/** Asks for a terminal and waits for what draws it, which is there once its broker has answered for its session */
async function drawn(info: ReturnType<typeof terminalInfo>) {
  const shown = terminalPool.ensure(info);
  await settled();
  return shown;
}
/** A runtime whose connections a case holds the far end of, newest last */
function streams(): FakeStream[] {
  const opened: FakeStream[] = [];
  stopRuntime?.();
  stopRuntime = startFeTestRuntime({
    terminalViews: (target) => {
      const stream = fakeStream(target);
      opened.push(stream);
      return stream;
    },
  });
  return opened;
}
/** The number a view is drawn from, for the session a terminal names */
const numberOf = ({ session }: { session?: string }) => sessionNumber(session!);
/** A session that a broker gave no terminal of these */
const ANOTHER = { session: '9001-1700000000000' };

beforeEach(() => {
  stopRuntime = startFeTestRuntime({ terminalViews: fakeStream });
  views.length = 0;
  sources.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  broker.holds = false;
  broker.held.clear();
  for (const id of made.splice(0)) terminalPool.dispose(id);
  stopRuntime?.();
  document.body.replaceChildren();
});

describe('a terminal in the pool', () => {
  it('is drawn by one view of its session, made once however often it is asked for', async () => {
    const info = terminal();
    const shown = await drawn(info);
    expect(terminalPool.ensure(info)).toBe(shown);
    expect(views.map((view) => view.session)).toEqual([numberOf(info)]);
    expect(lastView().element.dataset.apackTerminal, 'a page cannot find the terminal by its id').toBe(info.id);
  });

  it('is mounted only while a host has it, and its broker hears that it is off the screen', async () => {
    const info = terminal();
    await drawn(info);
    const { hints } = sources.at(-1)!;
    expect(lastView().mountedIn, 'a view was mounted before any host asked for it').toBeNull();
    expect(terminalPool.isShown(info.id)).toBe(false);
    expect(hints, 'a terminal nobody has seen holds its session to a size').toEqual([]);

    const attachment = terminalPool.attach(info.id, host())!;
    expect(lastView().mountedIn).not.toBeNull();
    expect(terminalPool.isShown(info.id)).toBe(true);
    expect(hints.at(-1)).toMatchObject({ visible: true });

    attachment.release();
    expect(lastView().mountedIn).toBeNull();
    expect(terminalPool.isShown(info.id)).toBe(false);
    expect(lastView().disposed, 'letting go of a terminal ended its view').toBe(false);
    // Until it hears this, a broker fits the terminal to a window that shows it to nobody, and goes on sending it rows
    expect(hints.at(-1)).toMatchObject({ visible: false });

    terminalPool.attach(info.id, host());
    expect(hints.at(-1)).toMatchObject({ visible: true });
  });

  it('has the keyboard once a person went to it: at once where it is seen, else as it comes up, and never by itself', async () => {
    const info = terminal();
    terminalPool.focus(info.id);
    await drawn(info);
    expect(lastView().focused).toBe(0);
    terminalPool.attach(info.id, host());
    expect(lastView().focused).toBe(1);

    terminalPool.focus(info.id);
    expect(lastView().focused).toBe(2);
    const shown = terminalPool.attach(info.id, host())!;
    expect(lastView().focused, 'the host that shows it next took the keyboard').toBe(2);

    // Off the screen it keeps its view, which can't have the keyboard there
    shown.release();
    terminalPool.focus(info.id);
    expect(lastView().focused, 'a terminal that nobody sees was given the keyboard').toBe(2);
    terminalPool.attach(info.id, host());
    expect(lastView().focused).toBe(3);
  });

  // During a remount the new host attaches before the old one releases
  it('goes to the newest host, whose predecessor then lets go of nothing', async () => {
    const info = terminal();
    await drawn(info);
    const first = terminalPool.attach(info.id, host())!;
    const second = host();
    const taken = terminalPool.attach(info.id, second)!;

    first.release();
    expect(second.contains(lastView().element), 'a host that was taken over from let the terminal go').toBe(true);
    taken.release();
    expect(second.childElementCount).toBe(0);
    // The same place shows it again, and a host that let go before has nothing left to let go of
    terminalPool.attach(info.id, second);
    taken.release();
    expect(second.contains(lastView().element)).toBe(true);
  });

  it('is not there to attach to once it has been disposed', async () => {
    const info = terminal();
    await drawn(info);
    terminalPool.dispose(info.id);
    expect(lastView().disposed).toBe(true);
    expect(terminalPool.attach(info.id, host())).toBeNull();
  });
});

describe('a shell replaced under a terminal', () => {
  it('is drawn by a new view of the new session, in the host the old one was in', async () => {
    const info = terminal();
    await drawn(info);
    const shown = host();
    terminalPool.attach(info.id, shown);
    const old = lastView();

    terminalPool.describe({ ...info, ...ANOTHER, pid: 9001, generation: 2 });
    await settled();

    expect(old.disposed, 'the view of a session that is gone was kept').toBe(true);
    expect(sources[0]!.disposed, 'the broker goes on sending what no view draws').toBe(true);
    expect(lastView().session).toBe(numberOf(ANOTHER));
    expect(shown.contains(lastView().element), 'the new shell is not drawn where the old one was').toBe(true);
  });

  it('leaves its last screen until the broker has answered for the new one', async () => {
    const info = terminal();
    await drawn(info);
    const shown = host();
    terminalPool.attach(info.id, shown);
    const old = lastView();

    broker.holds = true;
    terminalPool.describe({ ...info, ...ANOTHER });
    await settled();
    expect(shown.contains(old.element) && !old.disposed, 'the terminal went blank').toBe(true);

    broker.held.get(numberOf(ANOTHER))!();
    await settled();
    expect(old.disposed).toBe(true);
    expect(shown.contains(lastView().element)).toBe(true);
  });

  it('is drawn once where it was replaced again before its broker answered, and the answer nobody waits for is let go', async () => {
    const info = terminal();
    broker.holds = true;
    await drawn(info);
    terminalPool.describe({ ...info, ...ANOTHER });
    await settled();

    broker.held.get(numberOf(ANOTHER))!();
    await settled();
    broker.held.get(numberOf(info))!();
    await settled();

    expect(views.map((view) => view.session)).toEqual([numberOf(ANOTHER)]);
    expect(sources.map(({ sessionId, disposed }) => [sessionId, disposed])).toEqual([
      [numberOf(ANOTHER), false],
      [numberOf(info), true],
    ]);
  });

  it('is drawn nowhere when its terminal was closed before the broker answered', async () => {
    const info = terminal();
    broker.holds = true;
    await drawn(info);
    terminalPool.dispose(info.id);

    broker.held.get(numberOf(info))!();
    await settled();

    expect(views).toEqual([]);
    expect(sources.map(({ disposed }) => disposed)).toEqual([true]);
  });

  it('is learned from the list too, which is how a window that was not watching finds out', async () => {
    const info = terminal();
    await drawn(info);
    terminalPool.syncProcesses([{ ...info, ...ANOTHER }, terminalInfo('pool-unknown')]);
    await settled();
    expect(views.map((view) => view.session)).toEqual([numberOf(info), numberOf(ANOTHER)]);

    // The same session again is the same shell: nothing is replaced
    terminalPool.syncProcesses([{ ...info, ...ANOTHER }]);
    await settled();
    expect(views).toHaveLength(2);
  });

  it('begins at the end of its output, wherever the one before it was scrolled to', async () => {
    const info = terminal();
    const shown = await drawn(info);
    terminalPool.attach(info.id, host());
    lastView().reportFollowing(false);
    lastView().reportSelection(true);
    marks(lastView(), [command(4)]);
    expect(shown).toMatchObject({ following: false, hasSelection: true, commands: [{ id: 4 }] });

    terminalPool.describe({ ...info, ...ANOTHER });
    await settled();

    expect(shown, 'what was so of the shell before it is said of this one').toMatchObject({
      following: true,
      hasSelection: false,
      commands: [],
    });
  });

  it('is drawn by nothing where its terminal had none any more as the window first saw it', async () => {
    await drawn(terminal({ session: undefined, active: false, exited: { code: 2 } }));
    expect(views).toEqual([]);
  });
});

/** A command the shell marked, as the view holds it: one that succeeded, but for what a case says of it */
const command = (id: number, fields: Partial<CommandRecord> = {}): CommandRecord => ({
  id,
  command: 'make',
  cwd: null,
  startedMs: 1,
  finishedMs: 2,
  outcome: { kind: 'exited', code: 0 },
  promptLine: 0,
  outputLine: 1,
  endLine: 9,
  ...fields,
});
/** The view holds the commands before it tells a host of them, as it does */
const marks = (view: ReturnType<typeof lastView>, commands: CommandRecord[]) => {
  view.commands = commands;
  view.options.onCommands?.(commands);
};

describe('the output of a command, folded away', () => {
  it('is one header row where the output starts, and never while it is still arriving', async () => {
    const info = terminal();
    const shown = await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;
    const done = command(4);
    const running = command(6, { outcome: { kind: 'running' }, finishedMs: null, promptLine: 9, outputLine: 10, endLine: null });
    marks(lastView(), [done, running]);

    attachment.setFolded(done, true);
    attachment.setFolded(running, true);
    expect([...shown.folded]).toEqual([4, 6]);
    expect(lastView().folds).toEqual([{ first: 1, last: 8 }]);

    attachment.setFolded(done, false);
    expect([...shown.folded]).toEqual([6]);
    expect(lastView().folds).toEqual([]);
  });

  it('is folded in the view that is made again for the same shell, and in none of the shell that replaced it', async () => {
    terminalPool.disposeAll();
    const opened = streams();
    const info = terminal();
    const shown = await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;
    marks(lastView(), [command(4)]);
    attachment.setFolded(command(4), true);

    opened[0]!.answer();
    opened[0]!.drop();
    await settled();
    marks(lastView(), [command(4)]);
    expect(views).toHaveLength(2);
    expect(lastView().folds).toEqual([{ first: 1, last: 8 }]);

    // Its command with that number is another one
    terminalPool.describe({ ...info, ...ANOTHER });
    await settled();
    marks(lastView(), [command(4)]);
    expect(views).toHaveLength(3);
    expect(lastView().folds).toEqual([]);
    expect(shown.folded.size).toBe(0);
  });

  it('is the earlier of two that overlap, since the view refuses an overlap and a command callback must not throw', async () => {
    const info = terminal();
    await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;
    const first = command(6);
    const overlapping = command(8, { promptLine: 5, outputLine: 5, endLine: 12 });
    marks(lastView(), [first, overlapping]);

    expect(() => {
      attachment.setFolded(first, true);
      attachment.setFolded(overlapping, true);
    }).not.toThrow();
    expect(lastView().folds).toEqual([{ first: 1, last: 8 }]);
  });
});

describe('the commands of a terminal, as its host draws them', () => {
  it('are there as the shell marks them, and running one again types its text and Enter', async () => {
    const info = terminal();
    const shown = await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;
    marks(lastView(), [command(4, { outcome: { kind: 'exited', code: 2 } })]);
    expect(shown.commands.map(({ id }) => id)).toEqual([4]);

    attachment.rerun('make');
    expect(lastView().typed).toEqual(['make\r']);
  });

  it("has one command's output copied on request, by that command", async () => {
    const info = terminal();
    await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;
    expect(await attachment.copyCommand(command(8))).toBe(true);
    expect(lastView().copiedCommands).toEqual([8]);
  });
});

describe('whether a selection is copied as the pointer is let go', () => {
  it('is given to every view, the ones already up as well as those made after it is set', async () => {
    const up = terminal();
    await drawn(up);
    const viewOf = (info: typeof up) => views.filter((view) => view.session === numberOf(info)).at(-1)!;
    try {
      terminalPool.setCopyOnSelect(true);
      expect(viewOf(up).copyOnSelect, 'a view already up was not told').toBe(true);

      const later = terminal();
      await drawn(later);
      expect(viewOf(later).options.copyOnSelect, 'a view made after was not given it').toBe(true);

      terminalPool.setCopyOnSelect(false);
      expect(viewOf(up).copyOnSelect).toBe(false);
    } finally {
      terminalPool.setCopyOnSelect(false);
    }
  });
});

describe('the cursor and link settings a view is made with', () => {
  it("are the defaults until a setting says otherwise: a hollow inactive cursor and declared links, and no blink of the view's own", async () => {
    const info = terminal();
    await drawn(info);
    expect(lastView().options.cursorInactive).toBe('hollow');
    expect(lastView().options, 'a view draws the blink its session says').not.toHaveProperty('cursorBlink');
    expect(lastView().options.linkPreview, 'the link preview a view is made with, unset').toBe('osc8');
  });

  it('come from the code settings, and an unknown value is the default', () => {
    expect(viewSettingsOf({ cursorInactiveStyle: 'underline', cursorBlink: 'on', linkPreview: 'all' } as never)).toEqual({
      cursorInactive: 'underline',
      linkPreview: 'all',
    });
    expect(viewSettingsOf({ cursorInactiveStyle: 'sparkle', linkPreview: 'everything' } as never)).toEqual({
      cursorInactive: 'hollow',
      linkPreview: 'osc8',
    });
    expect(viewSettingsOf(undefined)).toEqual({ cursorInactive: 'hollow', linkPreview: 'osc8' });
  });

  it('reach a view made after they are set, from the constructor', async () => {
    try {
      terminalPool.setViewSettings({ cursorInactive: 'bar', linkPreview: 'all' });
      const info = terminal();
      await drawn(info);
      expect(lastView().options).toMatchObject({ cursorInactive: 'bar', linkPreview: 'all' });
    } finally {
      terminalPool.setViewSettings(viewSettingsOf(undefined));
    }
  });

  /**
   * A view already drawn is given the change through its setter and is not made again: its element stays where it
   * is in the host, and it is neither disposed nor mounted again, so its selection and scroll position stay.
   */
  it.each([
    ['cursorInactive', { cursorInactive: 'bar' as const }, 'setCursorInactive', 'bar'],
    ['linkPreview', { linkPreview: 'all' as const }, 'setLinkPreview', 'all'],
  ])('changing %s calls its setter on a drawn view and keeps that view', async (_name, change, setter, value) => {
    const info = terminal();
    await drawn(info);
    const container = host();
    terminalPool.attach(info.id, container);
    const before = lastView();
    const viewsBefore = views.length;
    const mounts = before.mounts;

    try {
      terminalPool.setViewSettings({ ...viewSettingsOf(undefined), ...change });
      expect(before.settingChanges).toEqual([{ setter, value }]);
      expect(lastView(), 'the view was made again').toBe(before);
      expect(views.length, 'a view was made').toBe(viewsBefore);
      expect(before.disposed, 'the view was disposed').toBe(false);
      expect(before.mounts, 'the view was mounted again').toBe(mounts);
      expect(container.contains(before.element), 'the view left its host').toBe(true);
    } finally {
      terminalPool.setViewSettings(viewSettingsOf(undefined));
    }
  });

  it('call no setter for a setting that does not change', async () => {
    const info = terminal();
    await drawn(info);
    const before = lastView();
    terminalPool.setViewSettings(viewSettingsOf(undefined));
    expect(before.settingChanges).toEqual([]);
    expect(lastView()).toBe(before);
  });

  it('do not remake a view when they do not change', async () => {
    const info = terminal();
    await drawn(info);
    const before = lastView();
    terminalPool.setViewSettings(viewSettingsOf(undefined));
    expect(lastView()).toBe(before);
  });
});

describe('the room a terminal has', () => {
  /** What the broker was told of the last view's size, in columns, and whether it is seen */
  const told = () => sources.at(-1)!.hints.map(({ size, visible }) => [size.cols, visible]);

  it('is told once it has settled, so a drag is one resize of the pty and not one a frame', async () => {
    const info = terminal();
    await drawn(info);
    vi.useFakeTimers();
    terminalPool.attach(info.id, host());
    expect(told(), 'the first size waited').toEqual([[80, true]]);

    for (let cols = 101; cols <= 120; cols += 1) lastView().reportFit(cols, 30);
    expect(told(), 'sizes inside the settling window were sent as they came').toHaveLength(1);
    await vi.advanceTimersByTimeAsync(RESIZE_SETTLE_MS);
    expect(told(), 'the size it settled on is not the one that was sent').toEqual([
      [80, true],
      [120, true],
    ]);
    await vi.advanceTimersByTimeAsync(RESIZE_SETTLE_MS * 2);
    expect(told(), 'a size that stays was told again').toHaveLength(2);
  });

  it('is none as soon as nobody sees it, whatever was still settling', async () => {
    const info = terminal();
    await drawn(info);
    vi.useFakeTimers();
    const attachment = terminalPool.attach(info.id, host())!;
    lastView().reportFit(110, 30);
    attachment.release();
    expect(told()).toEqual([
      [80, true],
      [110, false],
    ]);
    await vi.advanceTimersByTimeAsync(RESIZE_SETTLE_MS * 2);
    expect(told(), 'a size held back was told for a terminal that is off the screen').toHaveLength(2);
  });
});

/** What it shows has the size that its terminal had, which a window that looks back can't change */
describe('a recording that is looked back through', () => {
  /** A place with room for this many cells of the terminals' own size, with the strip beside the rows */
  const roomFor = (cols: number, rows: number, place = host()) => {
    Object.defineProperty(place, 'clientWidth', { configurable: true, value: 8 + cols * 14 * 0.6 });
    Object.defineProperty(place, 'clientHeight', { configurable: true, value: rows * 14 * 1.25 });
    return place;
  };
  const letters = () => lastView().font.size;
  // jsdom has no canvas, and what measures a font here needs none (`measure`)
  beforeEach(() => {
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    return () => canvas.mockRestore();
  });

  it('is drawn in letters small enough to show all of it, and no smaller than that takes', async () => {
    const info = terminal();
    terminalPool.ensure(info, { isRecording: true });
    await settled();
    const place = roomFor(80, 20);
    terminalPool.attach(info.id, place);
    const source = sources.at(-1)!;

    source.shows({ cols: 80, rows: 20 });
    expect(letters()).toBe(14);
    source.shows({ cols: 80, rows: 24 });
    expect(letters(), 'the newest rows are cut off').toBe(11.5);
    source.shows({ cols: 160, rows: 24 });
    expect(letters(), 'the ends of its lines are cut off').toBe(7);

    roomFor(160, 24, place);
    lastView().reportFit(160, 24);
    expect(letters(), 'it was not drawn larger as its room grew').toBe(14);
    source.shows({ cols: 500, rows: 24 });
    expect(letters(), 'it was drawn in letters nobody can read').toBe(6);
  });

  it('is the only one drawn so: a terminal is given the size its window has room for', async () => {
    const info = terminal();
    await drawn(info);
    terminalPool.attach(info.id, roomFor(80, 20));
    sources.at(-1)!.shows({ cols: 160, rows: 48 });
    lastView().reportFit(80, 20);
    expect(letters(), 'its letters shrink for as long as a new size settles').toBe(14);
  });
});

describe('what a host shows and asks of a terminal', () => {
  it('is as the host before it left it: scrolled back, and with what was selected', async () => {
    const info = terminal();
    const shown = await drawn(info);
    expect(shown).toMatchObject({ following: true, hasSelection: false });
    const first = terminalPool.attach(info.id, host())!;
    lastView().reportFollowing(false);
    lastView().reportSelection(true);
    first.release();

    terminalPool.attach(info.id, host());
    expect(terminalPool.ensure(info)).toMatchObject({ following: false, hasSelection: true });
  });

  it('reaches the view', async () => {
    const info = terminal();
    await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;

    attachment.focus();
    attachment.refit();
    attachment.followOutput();
    attachment.clear();
    attachment.selectAll();
    attachment.paste('pasted text');
    expect(await attachment.copy()).toBe(true);

    const view = lastView();
    expect([view.focused, view.fits, view.followed, view.cleared, view.selectedAll, view.copies]).toEqual([1, 1, 1, 1, 1, 1]);
    expect(view.pasted).toEqual(['pasted text']);
  });
});

it('asks its host about a paste that could run something, and pastes none that there is nobody to ask about', async () => {
  const info = terminal();
  await drawn(info);
  const onPaste = vi.fn(async () => true);
  const attachment = terminalPool.attach(info.id, host(), { onPaste })!;
  expect(await lastView().options.confirmPaste!('one\ntwo')).toBe(true);
  expect(onPaste).toHaveBeenCalledWith('one\ntwo');

  attachment.release();
  expect(await lastView().options.confirmPaste!('one\ntwo')).toBe(false);
  expect(onPaste).toHaveBeenCalledOnce();
});

describe('who types in a terminal', () => {
  const hasKeys = (view: ReturnType<typeof lastView>) => view.element.contains(document.activeElement);

  it('goes on doing so in the shell that comes after it, and in what is drawn anew', async () => {
    const info = terminal();
    await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;
    attachment.focus();
    terminalPool.describe({ ...info, ...ANOTHER });
    await settled();
    expect(views).toHaveLength(2);
    expect(hasKeys(lastView()), 'the shell that came after it lost them').toBe(true);

    attachment.release();
    expect(hasKeys(lastView())).toBe(false);
    terminalPool.attach(info.id, host());
    expect(hasKeys(lastView()), 'they went with the host that was drawn anew').toBe(true);
  });

  it('does not take them from another that was asked for as its host went', async () => {
    const [left, next] = [terminal(), terminal()];
    await drawn(left);
    const attachment = terminalPool.attach(left.id, host())!;
    attachment.focus();
    const typedIn = lastView();
    terminalPool.focus(next.id);
    attachment.release();
    terminalPool.attach(left.id, host());
    expect(hasKeys(typedIn)).toBe(false);

    await drawn(next);
    terminalPool.attach(next.id, host());
    expect(hasKeys(lastView())).toBe(true);
  });

  it('has them in one with no shell once another starts there, and not where nothing was asked to', async () => {
    const gone = { session: undefined, active: false, exited: { code: null, unreached: true } } as const;
    const [left, started] = [terminal(gone), terminal(gone)];
    for (const info of [left, started]) {
      await drawn(info);
      terminalPool.attach(info.id, host());
    }
    terminalPool.focus(left.id);
    terminalPool.describe({ ...left, session: '9001-1700000000000', exited: undefined });
    await settled();
    expect(hasKeys(lastView())).toBe(false);

    terminalPool.focus(started.id, { isStarting: true });
    terminalPool.describe({ ...started, session: '9002-1700000000000', exited: undefined });
    await settled();
    expect(hasKeys(lastView())).toBe(true);
  });
});

describe('what happens to a terminal that the person is told of', () => {
  const pressed = (key: string) => lastView().options.onKey!(new KeyboardEvent('keydown', { key }));

  it('is another shell in the place of the one that was here, until a key is pressed in it', async () => {
    const info = terminal();
    const shown = await drawn(info);
    expect(shown.news, 'its first shell was said to be another').toBeNull();

    terminalPool.describe({ ...info, ...ANOTHER, pid: 4242 });
    await settled();
    expect(shown.news).toEqual({ kind: 'restarted', pid: 4242 });
    expect(pressed('l'), 'the key was kept from the program').toBe(false);
    expect(shown.news).toBeNull();
  });

  it.each([
    ['more than fits in one message', new WireError('LimitExceeded'), 'too-large'],
    ['a connection that has gone', new Error('connection closed before broker answered'), 'not-taken'],
    ['an answer that is none', new WireError('InvalidTag'), 'not-taken'],
  ])('is a paste that failed because of %s, from the menu and by the keys', async (_name, failure, why) => {
    const info = terminal();
    const shown = await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;
    lastView().pasteFailure = failure;
    attachment.paste('one');
    await settled();
    expect(shown.news).toEqual({ kind: 'not-pasted', why });

    attachment.dismissNews();
    expect(shown.news).toBeNull();
    lastView().options.onPasteError!(failure);
    expect(shown.news).toEqual({ kind: 'not-pasted', why });
  });

  it('is a paste into one that nothing draws yet', async () => {
    broker.holds = true;
    const info = terminal();
    const shown = await drawn(info);
    terminalPool.attach(info.id, host())!.paste('one');
    await settled();
    expect(shown.news).toEqual({ kind: 'not-pasted', why: 'not-taken' });
  });
});

describe('finding words in a terminal', () => {
  const error = { text: 'error', matchCase: false };

  it('asks the session, says at which of how many places it is, and goes from the newest to the older ones', async () => {
    const info = terminal();
    const shown = await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;
    const view = lastView();
    view.matches = 3;
    attachment.find(error);
    expect(shown.found, 'it says how many there are before the session has').toBeUndefined();
    await settled();
    expect([view.searches, view.matchCases]).toEqual([['error'], [false]]);
    expect(shown).toMatchObject({ finding: error, found: { current: 1, total: 3, more: false } });

    attachment.stepTo('next');
    expect(shown.found!.current).toBe(2);
    attachment.stepTo('previous');
    expect(shown.found!.current).toBe(1);

    view.reportFound(4);
    expect(shown.found!.total, 'the count stayed as the search left it while output went on').toBe(4);

    // Found nowhere, which a view that found nothing before tells of only as its answer
    view.matches = 0;
    attachment.find({ text: 'Error', matchCase: true });
    await settled();
    expect(view.matchCases.at(-1)).toBe(true);
    expect(shown.found).toMatchObject({ total: 0 });
  });

  it('says nothing of places once there are no words to find, whatever is still answered of those before', async () => {
    const info = terminal();
    const shown = await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;
    lastView().matches = 3;
    attachment.find(error);
    attachment.find({ text: '', matchCase: false });
    await settled();
    expect(shown).toMatchObject({ finding: { text: '' }, found: undefined });

    attachment.find(error);
    attachment.find(null);
    await settled();
    expect(shown).toMatchObject({ finding: null, found: undefined });
    expect(lastView().searches.at(-1), 'the places of a search nobody is looking at stayed marked').toBe('');
    lastView().reportFound(6);
    expect(shown.found).toBeUndefined();
  });

  it('goes on in the shell that replaced the one it began in', async () => {
    const info = terminal();
    const shown = await drawn(info);
    lastView().matches = 3;
    terminalPool.attach(info.id, host())!.find(error);
    await settled();

    terminalPool.describe({ ...info, ...ANOTHER });
    await settled();
    expect(lastView().session).toBe(9001);
    expect(lastView().searches).toEqual(['error']);
    expect(shown.found, 'what was found in the shell before is said of this one').toMatchObject({ total: 0 });
  });

  it("is asked for by the app's keys, and the shell's own Control-F is left to the shell", async () => {
    const info = terminal();
    await drawn(info);
    const onFind = vi.fn();
    terminalPool.attach(info.id, host(), { onFind });
    const isTaken = (type: 'keydown' | 'keyup', init: KeyboardEventInit) =>
      lastView().options.onKey!(new KeyboardEvent(type, { key: 'f', code: 'KeyF', ...init }));

    expect(isTaken('keydown', { ctrlKey: true }), 'readline never saw its own key').toBe(false);
    expect(isTaken('keydown', { ctrlKey: true, shiftKey: true, altKey: true })).toBe(false);
    expect(onFind).not.toHaveBeenCalled();
    expect(isTaken('keydown', { key: 'F', ctrlKey: true, shiftKey: true })).toBe(true);
    expect(isTaken('keyup', { key: 'F', ctrlKey: true, shiftKey: true })).toBe(false);
    expect(onFind).toHaveBeenCalledOnce();
  });
});

describe('what a program printed', () => {
  it("opens as the file it names: against the shell's directory, at the line and column a compiler put after it", async () => {
    const info = terminal({ cwd: '/work/app' });
    await drawn(info);
    const opened: Array<[string, { line: number; column: number } | undefined]> = [];
    terminalPool.attach(info.id, host(), {
      onOpenPath: (path, at) => {
        opened.push([path, at]);
      },
    });
    const click = (target: string) =>
      lastView().options.onLink!({ kind: 'path', target, start: 0, end: 0 } as never, new MouseEvent('click'));

    click('src/main.ts:12:5');
    click('./lib/../README.md');
    click('/etc/hosts:3');
    expect(opened).toEqual([
      ['/work/app/src/main.ts', { line: 12, column: 5 }],
      ['/work/app/README.md', undefined],
      ['/etc/hosts', { line: 3, column: 1 }],
    ]);
  });

  it('opens against the directory the shell is in now, which the surface says as it changes', async () => {
    const info = terminal({ cwd: '/work/app' });
    await drawn(info);
    const opened: string[] = [];
    terminalPool.attach(info.id, host(), {
      onOpenPath: (path) => {
        opened.push(path);
      },
    });
    terminalPool.describe({ ...info, cwd: '/work/app/sub' });

    lastView().options.onLink!({ kind: 'path', target: 'src/a.ts:3', start: 0, end: 0 } as never, new MouseEvent('click'));

    expect(opened).toEqual(['/work/app/sub/src/a.ts']);
  });

  it('keeps the screen of a shell that ended, and is not drawn once it is gone', async () => {
    const info = terminal();
    await drawn(info);
    const view = lastView();
    // As the list has a terminal whose shell ended: no session, and what it ended with
    const { session: _gone, ...rest } = info;
    const ended = { ...rest, active: false, exited: { code: 1 } };

    terminalPool.describe(ended);
    expect(view.disposed, 'the last thing the shell said was taken off the screen').toBe(false);

    // Another terminal ends before any host in this window has shown it
    const other = terminal();
    const { session: _other, ...otherRest } = other;
    terminalPool.describe({ ...otherRest, active: false, exited: { code: 1 } });
    const before = views.length;
    await drawn(other);
    expect(views.length, 'a view was made for a session the broker has forgotten').toBe(before);
  });

  it('is copied as the output of the last command that finished', async () => {
    const info = terminal();
    await drawn(info);
    const attachment = terminalPool.attach(info.id, host())!;
    const view = lastView();
    expect(await attachment.copyLastOutput(), 'a shell that marks no commands had one to copy').toBe(false);

    // However a command ended, and whoever said so, it has printed all it will: only one still running has not
    view.commands = [command(2), command(4, { outcome: { kind: 'claimed', code: null } }), command(6, { outcome: { kind: 'running' } })];
    expect(await attachment.copyLastOutput()).toBe(true);
    // The one still running has printed only part of what it will
    expect(view.selectedOutputs).toEqual([4]);
    expect(view.copies).toBe(1);
  });
});

describe("the window's connection to the broker", () => {
  it('is one for every terminal it draws, and closed when the surface lets all of them go', async () => {
    terminalPool.disposeAll();
    const opened = streams();
    await drawn(terminal());
    await drawn(terminal());
    expect(opened, 'each terminal opened a connection of its own').toHaveLength(1);

    terminalPool.disposeAll();
    expect(
      opened.map((stream) => stream.closed),
      'the views were ended and the socket under them left open',
    ).toEqual([1]);
    expect(views.every((view) => view.disposed)).toBe(true);
    made.length = 0;
  });

  it('is one for each broker its terminals are on, asked for by the target a terminal names', async () => {
    terminalPool.disposeAll();
    const opened = streams();
    const before = connections.length;
    await drawn(terminal());
    await drawn(terminal({ target: { id: 'tt_1', label: 'devbox', key: 'aaaaaaaaaaaa' } }));
    await drawn(terminal({ target: { id: 'tt_1', label: 'devbox', key: 'aaaaaaaaaaaa' } }));
    await drawn(terminal({ target: { id: 'tt_2', label: 'box', key: 'bbbbbbbbbbbb' } }));
    expect(opened, 'two terminals on one target each opened a connection to it').toHaveLength(3);
    expect(connections.slice(before)).toEqual([undefined, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb']);
  });

  it('is made again, once, when one that had been answering ends, and each terminal is drawn over the new one', async () => {
    terminalPool.disposeAll();
    const opened = streams();
    const info = terminal();
    await drawn(info);
    terminalPool.attach(info.id, host());
    opened[0]!.answer();
    const first = lastView();

    broker.holds = true;
    opened[0]!.drop();
    await settled();
    expect(opened, 'the terminal was left on a connection that had ended').toHaveLength(2);
    expect(first.mountedIn, 'the terminal went blank until the new connection answered').not.toBeNull();

    broker.held.get(numberOf(info))!();
    await settled();
    expect(first.disposed).toBe(true);
    expect(lastView()).not.toBe(first);
    expect(lastView().session).toBe(numberOf(info));
    expect(lastView().mountedIn, 'the terminal a host was showing was drawn again nowhere').not.toBeNull();
  });

  it('is made again only once until someone shows the terminal again, however often the far side answers and leaves', async () => {
    terminalPool.disposeAll();
    const opened = streams();
    const info = terminal();
    const shown = await drawn(info);
    terminalPool.attach(info.id, host());

    opened[0]!.answer();
    opened[0]!.drop();
    await settled();
    opened[1]!.answer();
    opened[1]!.drop();
    await settled();

    expect(opened, 'a peer that answers and leaves was asked for a third time').toHaveLength(2);
    expect(shown.undrawn).toBe('disconnected');

    // A person showing it again is a reason to try
    const again = terminalPool.attach(info.id, host())!;
    await settled();
    expect(opened).toHaveLength(3);
    expect(shown.undrawn).toBeNull();

    // And so is one who asks for it
    opened[2]!.drop();
    await settled();
    expect(shown.undrawn).toBe('disconnected');
    again.reconnect();
    await settled();
    expect(opened).toHaveLength(4);
    expect(shown.undrawn).toBeNull();
  });

  it('is not asked for again when it ends without ever having answered, and the terminal says it cannot be reached', async () => {
    terminalPool.disposeAll();
    const opened = streams();
    const shown = await drawn(terminal());

    opened[0]!.drop();
    await settled();

    expect(opened, 'a broker that is not there was asked again').toHaveLength(1);
    expect(shown.undrawn).toBe('disconnected');
  });

  it('leaves a terminal whose shell has ended as it was when it ends, screen and all', async () => {
    terminalPool.disposeAll();
    const opened = streams();
    const info = terminal();
    const shown = await drawn(info);
    const place = host();
    terminalPool.attach(info.id, place);
    const { session: _gone, ...rest } = info;
    terminalPool.describe({ ...rest, active: false, exited: { code: 1 } });

    opened[0]!.drop();
    await settled();

    expect(place.contains(lastView().element) && !lastView().disposed, 'what its shell last said was taken off the screen').toBe(true);
    expect(shown.undrawn, 'nothing is to be drawn of it, so nothing failed').toBeNull();
  });
});

describe('the pictures of the terminals', () => {
  it('are held once for the window, and let go with the last of what draws them', async () => {
    terminalPool.disposeAll();
    await drawn(terminal());
    await drawn(terminal());
    const caches = views.map((view) => view.options.imageCache as unknown as { disposed: boolean });
    expect(caches[0]).toBe(caches[1]);
    expect(caches[0]!.disposed).toBe(false);

    terminalPool.disposeAll();
    expect(caches[0]!.disposed).toBe(true);
    made.length = 0;
  });
});

describe('a host mounted with a terminal as it was', () => {
  it('draws the shell the surface last described, not the one the host was made with', async () => {
    const before = terminal();
    await drawn(before);
    // The shell under it was replaced while a tab went on holding the terminal as it was
    terminalPool.describe({ ...before, ...ANOTHER, pid: 4242, generation: 2 });
    await settled();
    const current = lastView();

    await drawn(before);

    expect(lastView(), "a host mounting with what it was made with replaced the running shell's view").toBe(current);
    expect(lastView().session).toBe(numberOf(ANOTHER));
  });

  it('draws the shell every terminal was last listed with, for a terminal no host had shown yet', async () => {
    const before = terminal();
    terminalPool.syncProcesses([{ ...before, ...ANOTHER, pid: 4243 }]);

    await drawn(before);

    expect(lastView().session).toBe(numberOf(ANOTHER));
  });
});

describe('a path a program printed', () => {
  it('is resolved in the shape of the directory the shell is in', async () => {
    const { resolvePath } = await import('#features/code/fe/utils/terminal-pool.ts');
    expect(resolvePath('/Users/me/app', 'src/../lib/a.ts')).toBe('/Users/me/app/lib/a.ts');
    expect(resolvePath('/Users/me/app', '/etc/hosts')).toBe('/etc/hosts');
    expect(resolvePath('C:\\Users\\me\\app', 'src/view.ts')).toBe('C:\\Users\\me\\app\\src\\view.ts');
    expect(resolvePath('C:\\Users\\me\\app', '..\\lib\\a.ts')).toBe('C:\\Users\\me\\lib\\a.ts');
    expect(resolvePath('C:\\Users\\me', 'D:\\work\\b.rs')).toBe('D:\\work\\b.rs');
    expect(resolvePath('C:\\Users\\me', '\\Windows\\win.ini')).toBe('C:\\Windows\\win.ini');
  });
});

describe('a link a program printed', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("goes to the main process under the terminal's own policy, whether it was detected or declared", async () => {
    const openTerminalLink = vi.fn(async () => true);
    vi.stubGlobal('electronAPI', { shell: { openTerminalLink } });
    const info = terminal();
    await drawn(info);
    const opened: string[] = [];
    terminalPool.attach(info.id, host(), {
      onOpenPath: (path) => {
        opened.push(path);
      },
    });
    const click = (kind: string, target: string) =>
      lastView().options.onLink!({ kind, target, start: 0, end: 0 } as never, new MouseEvent('click'));

    click('url', 'https://example.com/docs');
    click('declared', 'mailto:someone@example.com');

    expect(openTerminalLink.mock.calls).toEqual([['https://example.com/docs'], ['mailto:someone@example.com']]);
    expect(opened, 'a link was opened as a file').toEqual([]);
  });

  it('a path still goes to the file opener and not to the link bridge', async () => {
    const openTerminalLink = vi.fn(async () => true);
    vi.stubGlobal('electronAPI', { shell: { openTerminalLink } });
    const info = terminal({ cwd: '/work/app' });
    await drawn(info);
    const opened: string[] = [];
    terminalPool.attach(info.id, host(), {
      onOpenPath: (path) => {
        opened.push(path);
      },
    });

    lastView().options.onLink!({ kind: 'path', target: 'src/a.ts:3', start: 0, end: 0 } as never, new MouseEvent('click'));

    expect(opened).toEqual(['/work/app/src/a.ts']);
    expect(openTerminalLink).not.toHaveBeenCalled();
  });
});

describe('the shared renderer clock', () => {
  it('is omitted from TerminalView when the host runtime binds no clock', async () => {
    const info = terminal();
    await drawn(info);
    expect(lastView().options.clock).toBeUndefined();
  });

  it('passes the bound host clock to TerminalView and disposes views before the clock closes', async () => {
    let waiting = 0;
    let closed = false;
    const disposeListeners = new Set<() => void>();
    const clock = {
      now: () => 1_700_000_000_000,
      monotonic: () => 100,
      after: (_ms: number, _run: () => void) => {
        if (closed) throw new Error('Clock is closed');
        waiting += 1;
        let cancelled = false;
        return () => {
          if (cancelled) return;
          cancelled = true;
          waiting -= 1;
        };
      },
    };

    stopRuntime?.();
    stopRuntime = startFeTestRuntime({
      clock,
      onDispose: (listener) => {
        disposeListeners.add(listener);
        return () => {
          disposeListeners.delete(listener);
        };
      },
    });

    const info = terminal();
    await drawn(info);
    const view = lastView();
    expect(view.options.clock).toBe(clock);
    expect(disposeListeners.size).toBe(1);

    // Simulate a timer armed by TerminalView on the shared clock and cancelled in view.dispose()
    const cancelViewTimer = view.options.clock!.after(530, () => {});
    const originalDispose = view.dispose.bind(view);
    view.dispose = () => {
      cancelViewTimer();
      originalDispose();
    };
    expect(waiting).toBe(1);

    // Host teardown runs registered dispose hooks before closing the shared clock
    for (const listener of [...disposeListeners].reverse()) listener();
    expect(view.disposed).toBe(true);
    expect(waiting, 'view timer was still armed when the shared clock closed').toBe(0);
    expect(disposeListeners.size).toBe(0);
    closed = true;
    made.length = 0;
  });

  it('unregisters its host dispose hook once the last terminal is disposed and re-registers on a new host', async () => {
    const firstListeners = new Set<() => void>();
    stopRuntime?.();
    stopRuntime = startFeTestRuntime({
      onDispose: (listener) => {
        firstListeners.add(listener);
        return () => {
          firstListeners.delete(listener);
        };
      },
    });

    const first = terminal();
    await drawn(first);
    expect(firstListeners.size).toBe(1);

    terminalPool.dispose(first.id);
    expect(firstListeners.size).toBe(0);

    const secondListeners = new Set<() => void>();
    stopRuntime();
    stopRuntime = startFeTestRuntime({
      onDispose: (listener) => {
        secondListeners.add(listener);
        return () => {
          secondListeners.delete(listener);
        };
      },
    });

    const second = terminal();
    await drawn(second);
    expect(secondListeners.size).toBe(1);
  });
});

describe("the window's theme", () => {
  const root = document.documentElement;
  /** A theme change is told on a microtask, as a `MutationObserver` tells it */
  const setTheme = async (theme: string) => {
    root.dataset.theme = theme;
    await Promise.resolve();
  };
  afterEach(() => delete root.dataset.theme);

  it('draws a terminal in the colours of the theme it is made in', async () => {
    await drawn(terminal());
    expect(lastView().themes.at(-1)).toMatchObject({ background: 0x1b1b1b });
    expect(lastView().themes.at(-1), "a dark terminal keeps a program's own colours").not.toHaveProperty('minimumContrast');

    root.dataset.theme = 'light';
    await drawn(terminal());
    expect(lastView().themes.at(-1)).toMatchObject({ background: 0xffffff, minimumContrast: 4.5 });
  });

  it('draws every terminal again as the theme changes, and none once they have gone', async () => {
    const infos = [terminal(), terminal()];
    for (const info of infos) await drawn(info);
    await setTheme('light');
    expect(views.map((view) => view.themes.map(({ background }) => background))).toEqual([
      [0x1b1b1b, 0xffffff],
      [0x1b1b1b, 0xffffff],
    ]);

    for (const { id } of infos) terminalPool.dispose(id);
    await setTheme('dark');
    expect(views.map((view) => view.themes.length)).toEqual([2, 2]);
  });
});
