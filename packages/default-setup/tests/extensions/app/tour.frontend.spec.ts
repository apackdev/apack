// The tour: where it takes the user, what it leaves as they had it, and how they get out of it. That its ring is around what
// it tells of takes a window that is laid out: tests/e2e/ui/tour.spec.ts
import { leaveNothing, openThreads } from '../../_support/threads-window.ts';
import { state } from '@apackdev/state';
import { untypedOpenSurface } from '@apackdev/sdk/fe';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { startShell } from '@apackdev/tools/testing/harness';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, ref } from 'vue';
import Chat from '#features/threads/fe/chat/chat.vue';
import Tour from '../../../src/extensions/app/Tour.vue';
import { standInForLayout } from '../../_support/chat-input.ts';
import { button, focused, mount, press } from '../../_support/page.ts';

beforeEach(standInForLayout);
afterEach(() => {
  leaveNothing();
  vi.unstubAllGlobals();
});

const card = () => document.querySelector('[role="dialog"][aria-label="Tour"]');
const title = () => card()!.querySelector('h2')!.textContent;
const isLast = () => card()!.textContent!.includes('Done');

describe('from one stop to the next', () => {
  /** The tour in a window that is on Pages, whose chat it is part of keeps how far it is */
  async function takeTour() {
    const surface = { state: state<{}, never>()({}) };
    const shell = await startShell({ surfaces: { pages: surface, code: surface, scripts: surface }, isMain: true });
    const at = ref(0);
    const ended = vi.fn();
    await mount({ setup: () => () => h(Tour, { at: at.value, onGo: (stop: number) => (at.value = stop), onEnd: ended }) });
    await settle();
    return { shell, ended };
  }
  /** Goes on with the key that presses the button, which has the focus all along */
  const goOn = async () => {
    await press('Enter');
    await settle();
  };

  it('tells of something else each time, shows Code when it comes to it, and ends where it began', async () => {
    const { shell, ended } = await takeTour();
    const of = Number(/1 of (\d+)/.exec(card()!.textContent!)![1]);
    const told = new Set([title()]);
    const opened = new Set([shell.opened()]);
    for (let stop = 2; stop <= of; stop++) {
      await goOn();
      expect(card()!.textContent).toContain(`${stop} of ${of}`);
      told.add(title());
      opened.add(shell.opened());
    }
    expect(told.size).toBe(of);
    expect([...opened]).toEqual(['default-setup/pages', 'default-setup/code']);
    expect(ended).not.toHaveBeenCalled();

    await goOn();
    expect(ended).toHaveBeenCalledOnce();
    expect(shell.opened()).toBe('default-setup/pages');
  });

  it('leaves the user where they went by themselves meanwhile', async () => {
    const { shell, ended } = await takeTour();
    while (!isLast()) await goOn();
    untypedOpenSurface('default-setup/scripts');
    await settle();
    button('Done').click();
    expect(ended).toHaveBeenCalledOnce();
    expect(shell.opened()).toBe('default-setup/scripts');
  });
});

describe('in the chat', () => {
  async function openTour() {
    const window = await openThreads(Chat);
    const take = async () => {
      window.send({ type: 'TAKE_TOUR' });
      await settle();
    };
    return { ...window, take };
  }

  it('opens a chat that was shut', async () => {
    const { shell, take } = await openTour();
    shell.stateSystem.send({ ref: 'host/application' }, { type: 'RESIZE_PANEL', panel: 'canvas', size: 95 });
    await take();
    expect(shell.read()!.data.panelSizes.canvasHeight).toBe(50);
  });

  it('goes on beside what the user does in the window, and leaves them in the message box', async () => {
    const { take } = await openTour();
    await take();
    const elsewhere = byRole('group', 'Agent and mode');
    elsewhere.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    elsewhere.querySelector('button')!.focus();
    await settle();
    expect(card()).not.toBeNull();
    expect(focused()).toBe('Claude Code');

    button('Skip tour').focus();
    await press('Enter');
    await settle();
    expect(card()).toBeNull();
    expect(focused()).toBe('Message the agent');
  });

  it('is left with Escape, and gives the focus back to what had it', async () => {
    const { take } = await openTour();
    const text = document.body.appendChild(document.createElement('textarea'));
    text.setAttribute('aria-label', 'Notes');
    text.focus();
    await take();
    expect(focused()).toBe('Next');
    await press('Escape');
    await settle();
    expect(card()).toBeNull();
    expect(focused()).toBe('Notes');
    text.remove();
  });

  it('begins again when it is taken while it is on', async () => {
    const { take } = await openTour();
    await take();
    const first = title();
    await press('Enter');
    await settle();
    expect(title()).not.toBe(first);
    await take();
    expect(title()).toBe(first);
  });
});
