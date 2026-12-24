// The terminals under the panels: which of them is drawn, and who has the keys.
//
// **A second mount draws, and that is a case here rather than a note.** The container is a child of the element
// reka-ui's `as-child` trigger clones, since a template ref on that element is bound for the first instance of a
// component in the process and no later one: a panel that is mounted again, as after a pack's reload, would stay
// blank until the window is reloaded.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@apackdev/terminal-view', async () => (await import('../../_support/terminal-view.ts')).viewModule());

const { startCodeSurface, terminalInfo } = await import('../../_support/terminal-host.ts');
const { terminalPool, loadDrawing } = await import('#features/code/fe/utils/terminal-pool.ts');
await loadDrawing();
const PanelTerminalSection = (await import('#features/code/fe/features/terminal/PanelTerminalSection.vue')).default;

let surface: ReturnType<typeof startCodeSurface> | undefined;
const info = terminalInfo('panel-1');

afterEach(() => {
  surface?.stop();
  surface = undefined;
  terminalPool.dispose(info.id);
  document.body.replaceChildren();
});

describe('the panel terminal host', () => {
  /**
   * A session is as large as every window that shows it has room for, so a panel that collapses has to let go of the
   * terminal it drew: its broker then hears that it is off the screen (the pool's own cases), and fits it to the others.
   */
  it('lets go of its terminal when the panel collapses', async () => {
    surface = startCodeSurface({ terminals: [info], panelTerminalId: info.id, panelTerminalExpanded: true });
    surface.mount(PanelTerminalSection);
    await surface.settle();
    expect(terminalPool.isShown(info.id)).toBe(true);

    await surface.togglePanel();

    expect(terminalPool.isShown(info.id)).toBe(false);
  });

  /** The id of one that is gone stays the selected one, and a host that went by it alone would go on holding its session */
  it('lets go of a terminal that leaves the list while it is still the selected one', async () => {
    surface = startCodeSurface({ terminals: [info], panelTerminalId: info.id, panelTerminalExpanded: true });
    surface.mount(PanelTerminalSection);
    await surface.settle();
    const entry = terminalPool.ensure(info);
    expect(entry.attachedContainer, 'the panel is not drawing the terminal').not.toBeNull();

    // The backend published a list without it — killed from a tab, from another window, or its shell exited
    // — and nothing cleared the selection
    await surface.setTerminals([]);

    expect(entry.attachedContainer, 'the panel still holds a terminal that is gone').toBeNull();
  });

  /**
   * **The remount, which is what the ref's position decides.** A pack's reload and this section being `v-if`'d
   * out and back are both this. Put the ref on the element `as-child` clones and this case fails while the one
   * above still passes, which is the whole reason it is here: a single-mount file could not see it.
   */
  it('draws again after a remount, which is what a pack reload is', async () => {
    surface = startCodeSurface({ terminals: [info], panelTerminalId: info.id, panelTerminalExpanded: true });
    surface.mount(PanelTerminalSection);
    await surface.settle();
    expect(terminalPool.ensure(info).attachedContainer, 'the first mount is not drawing').not.toBeNull();

    surface.unmount();
    surface.mount(PanelTerminalSection);
    await surface.settle();

    expect(terminalPool.ensure(info).attachedContainer, 'the remounted panel drew nothing').not.toBeNull();
  });

  it('gives the keys to the terminal that is pressed in the list, and to none that is drawn for another reason', async () => {
    const { views } = await import('../../_support/terminal-view.ts');
    const other = terminalInfo('panel-3');
    const timesFocused = ({ session }: typeof info) => views.findLast((view) => session!.startsWith(`${view.session}-`))!.focused;
    surface = startCodeSurface({ terminals: [info, other], panelTerminalId: info.id, panelTerminalExpanded: true });
    surface.mount(PanelTerminalSection);
    await surface.settle();
    expect(timesFocused(info), 'it was drawn as the panel was').toBe(0);

    const pressOther = async () => {
      surface!.root.querySelectorAll('[data-terminal-row]')[1]!.querySelector('button')!.click();
      await surface!.settle();
    };
    await pressOther();
    expect([timesFocused(info), timesFocused(other)]).toEqual([0, 1]);
    await pressOther();
    expect(timesFocused(other), 'it is drawn already').toBe(2);

    await surface.togglePanel();
    await surface.togglePanel();
    expect(terminalPool.isShown(other.id)).toBe(true);
    expect(timesFocused(other), 'opening the section asks for nobody').toBe(2);
    terminalPool.dispose(other.id);
  });

  it("shows beside a terminal's name what its program said, and that it keeps running", async () => {
    const other = terminalInfo('panel-2');
    surface = startCodeSurface({ terminals: [{ ...info, kept: true }, other], panelTerminalId: info.id, panelTerminalExpanded: true });
    surface.mount(PanelTerminalSection);
    await surface.settle();
    const rows = () => [...surface!.root.querySelectorAll('[data-terminal-row]')];
    const marks = (row: Element) => ({
      kept: row.querySelector('[data-terminal-kept]') !== null,
      attention: row.querySelector('[data-terminal-attention]') !== null,
      progress: row.querySelector('[data-terminal-progress]')?.textContent ?? null,
    });
    expect(rows().map(marks)).toEqual([
      { kept: true, attention: false, progress: null },
      { kept: false, attention: false, progress: null },
    ]);

    await surface.setActivity({ [other.id]: { bell: true, progress: { state: 'running', percent: 40 } } });
    expect(rows().map(marks)).toEqual([
      { kept: true, attention: false, progress: null },
      { kept: false, attention: true, progress: '40%' },
    ]);
    terminalPool.dispose(other.id);
  });

  /**
   * A recording is drawn over the terminal it is of, by a view of its own session, and the moment dragged
   * to is asked for — not once for every pixel of the drag.
   */
  it('draws a recording over its terminal, asks for the moment dragged to, and closes it when the host goes', async () => {
    vi.useFakeTimers();
    const { views } = await import('../../_support/terminal-view.ts');
    surface = startCodeSurface({ terminals: [info], panelTerminalId: info.id, panelTerminalExpanded: true });
    surface.mount(PanelTerminalSection);
    await surface.settle();
    expect(surface.root.querySelector('[data-terminal-rewind]')).toBeNull();

    const session = '909-1700000000000';
    await surface.setRewind({ terminalId: info.id, session, first: 1_000, last: 9_000, at: 9_000 });
    await surface.settle();
    const overlay = surface.root.querySelector('[data-terminal-rewind]')!;
    expect(overlay, 'nothing was drawn for the recording').not.toBeNull();
    const drawn = views.find((view) => view.session === 909);
    expect(drawn?.mountedIn && overlay.contains(drawn.mountedIn), 'the recording is drawn somewhere else').toBe(true);

    const moment = overlay.querySelector<HTMLInputElement>('[data-terminal-rewind-moment]')!;
    for (const value of ['3000', '4000', '5000']) {
      moment.value = value;
      moment.dispatchEvent(new Event('input'));
    }
    await vi.advanceTimersByTimeAsync(100);
    expect(surface.sent.filter((event) => event.type === 'terminal.REWIND_SEEK')).toEqual([{ type: 'terminal.REWIND_SEEK', at: 5000 }]);

    surface.unmount();
    expect(surface.sent.filter((event) => event.type === 'terminal.REWIND_CLOSE')).toHaveLength(1);
    terminalPool.dispose(`rewind:${session}`);
    vi.useRealTimers();
  });
});
