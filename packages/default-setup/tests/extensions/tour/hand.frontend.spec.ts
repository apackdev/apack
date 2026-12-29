// @vitest-environment jsdom
// The hand that uses the app in a tour: what it presses hears of it as of a mouse, and what it writes comes letter by letter
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { settle } from '@apackdev/sdk/testing/fe';
import { createClock } from '#extensions/tour/fe/clock.ts';
import { named, part } from '#extensions/tour/fe/find.ts';
import { createHand } from '#extensions/tour/fe/hand.ts';
import type { Look } from '#extensions/tour/fe/place.ts';
import { draw, fillInScreen, moving, pass, place } from './_support/screen.ts';

let over: AbortController;
beforeEach(() => {
  fillInScreen();
  over = new AbortController();
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function takeHand() {
  const [pointer, ripple] = [document.createElement('i'), document.createElement('i')];
  const clock = createClock(over.signal);
  const subject = shallowRef<Look>();
  const hand = createHand({ clock, over: over.signal, subject, pointer: shallowRef(pointer), ripple: shallowRef(ripple) });
  return { pointer, clock, hand, lookedAt: () => subject.value?.() };
}

/** What an element hears of a press, in the order it does */
function hear(element: Element): string[] {
  const heard: string[] = [];
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) element.addEventListener(type, () => heard.push(type));
  return heard;
}

it('takes the pointer from what the person pressed to the middle of something, and then presses that', async () => {
  const button = place(draw('<button>Send</button>'), 100, 40, 80, 20);
  const heard = hear(button);
  const { hand, pointer } = takeHand();

  hand.takeOver(place(draw('<button>Start</button>'), 500, 370, 24, 28));
  const pressing = hand.press(part('button'));
  await settle();
  expect(moving()).toEqual([
    { element: pointer, left: expect.any(Number), frames: [{ translate: '512px 384px' }, { translate: '140px 50px' }] },
  ]);
  expect(heard).toEqual([]);

  await pass(3_000);
  await pressing;
  expect(hand.at.value).toEqual({ x: 140, y: 50 });
  expect(heard).toEqual(['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']);
  expect(document.activeElement).toBe(button);
});

it('only points at something where that is all that is asked', async () => {
  const button = place(draw('<button>Send</button>'), 100, 40, 80, 20);
  const heard = hear(button);
  const { hand, clock, lookedAt } = takeHand();
  clock.skip();
  await hand.pointAt(part('button'));
  expect(hand.at.value).toEqual({ x: 140, y: 50 });
  expect(lookedAt()).toBe(button);
  expect(heard).toEqual([]);
});

it('goes after what moves while the pointer is on its way', async () => {
  const button = place(draw('<button>Send</button>'), 100, 40, 80, 20);
  const { hand } = takeHand();
  hand.takeOver(place(draw('<b></b>'), 500, 370, 24, 28));
  const pressing = hand.press(part('button'));
  await pass(500);
  place(button, 300, 40, 80, 20);
  await pass(4_000);
  await pressing;
  expect(hand.at.value).toEqual({ x: 340, y: 50 });
});

it('points at the words that something wide begins with', async () => {
  place(draw('<button>Send</button>'), 100, 40, 900, 20);
  const { hand, clock } = takeHand();
  clock.skip();
  await hand.press(part('button'));
  expect(hand.at.value).toEqual({ x: 220, y: 50 });
});

it('is looked at in what it uses, from when it goes there until that is gone', async () => {
  draw('<div><button id="first">Tides</button><button id="other">Tides</button><input></div>');
  const [start, first] = [place(draw('<b></b>'), 0, 0, 10, 10), document.querySelector('#first')!];
  const { hand, lookedAt } = takeHand();
  hand.takeOver(start);
  expect(lookedAt()).toBe(start);

  const pressing = hand.press(named('button', 'Tides'));
  await settle();
  expect(lookedAt()).toBe(first);
  await pass(3_000);
  await pressing;
  // What has the same name is something else
  first.remove();
  expect(lookedAt()).toBeUndefined();

  document.querySelector('input')!.focus();
  document.execCommand = vi.fn(() => true);
  void hand.type('tide');
  expect(lookedAt()).toBe(document.querySelector('input'));
});

it('presses keys where the focus is', async () => {
  const field = draw('<input>');
  field.focus();
  const heard: string[] = [];
  for (const type of ['keydown', 'keyup'] as const)
    document.addEventListener(type, ({ key, metaKey, target }) => heard.push(`${type} ${key} ${metaKey} ${(target as Element).tagName}`), {
      signal: over.signal,
    });
  const { hand, clock, lookedAt } = takeHand();
  clock.skip();
  await hand.strike({ key: 'k', code: 'KeyK', metaKey: true });
  expect(heard).toEqual(['keydown k true INPUT', 'keyup k true INPUT']);
  field.blur();
  expect(lookedAt()).toBeUndefined();
  const opened = draw('<input>');
  opened.focus();
  expect(lookedAt()).toBe(opened);
});

it('gives the focus to what a press is on, as the browser does, and not where that wants it to stay', async () => {
  draw('<div><button id="send"><b></b></button><button id="next" onmousedown="return false"></button></div>');
  place(document.querySelector('#next')!, 0, 0, 10, 10).addEventListener('mousedown', (event) => event.preventDefault());
  const { hand, clock } = takeHand();
  clock.skip();
  await hand.press(part('b'));
  expect(document.activeElement?.id).toBe('send');
  await hand.press(part('#next'));
  expect(document.activeElement?.id).toBe('send');
});

it('writes where the focus is, a letter at a time', async () => {
  const field = draw('<input>') as HTMLInputElement;
  field.focus();
  document.execCommand = vi.fn((_command, _asks, letter) => {
    (document.activeElement as HTMLInputElement).value += letter;
    return true;
  });
  const { hand } = takeHand();
  const typing = hand.type('tide');
  await pass(30);
  expect(field.value).toBe('ti');
  await pass(1_000);
  await typing;
  expect(field.value).toBe('tide');
});

it('presses nothing any more once the tour is over', async () => {
  const heard = hear(place(draw('<button>Send</button>'), 100, 40, 80, 20));
  const { hand } = takeHand();
  const pressing = hand.press(part('button'));
  const ended = expect(pressing).rejects.toThrow('cancelled');
  await pass(100);
  over.abort();
  await ended;
  expect(heard).toEqual([]);
});
