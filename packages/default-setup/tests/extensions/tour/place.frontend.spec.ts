// @vitest-environment jsdom
// Where a tour's ring and card are, in a window of 1024 by 768
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { effectScope, shallowRef, type EffectScope } from 'vue';
import { settle } from '@apackdev/sdk/testing/fe';
import { besides, useSight, type Box, type Look, type Spot } from '#extensions/tour/fe/place.ts';
import { draw, fillInScreen, place } from './_support/screen.ts';

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });

describe('the card', () => {
  const size = { width: 350, height: 150 };
  /** Where it goes from `now`, once `subject` is looked at */
  const goes = (subject: Box, { now, near = 0, around = [subject] }: { now: Spot; near?: number; around?: Box[] }) =>
    besides({ subject, around }, { size, now, near });

  it('is right beside what is looked at, where it has the shorter way to', () => {
    const subject = box(450, 300, 100, 40);
    expect(goes(subject, { now: { left: 12, top: 600 } })).toEqual({ left: 88, top: 300 });
    expect(goes(subject, { now: { left: 662, top: 600 } })).toEqual({ left: 562, top: 300 });
  });

  it('is below or above that where neither side has room', () => {
    const subject = box(100, 300, 824, 40);
    expect(goes(subject, { now: { left: 12, top: 600 } })).toEqual({ left: 100, top: 352 });
    expect(goes(subject, { now: { left: 12, top: 48 } })).toEqual({ left: 100, top: 138 });
  });

  it('hides nothing that has to stay in sight with it', () => {
    const subject = box(400, 300, 100, 20);
    const menu = box(380, 200, 200, 300);
    expect(goes(subject, { now: { left: 662, top: 300 }, around: [subject, menu] })).toEqual({ left: 592, top: 300 });
    const chat = box(592, 40, 432, 720);
    expect(goes(subject, { now: { left: 662, top: 300 }, around: [subject, menu, chat] })).toEqual({ left: 18, top: 300 });
  });

  it('stays where it is while that is near enough, and in the way of nothing', () => {
    const subject = box(100, 300, 100, 40);
    const now = { left: 300, top: 400 };
    // 100 across, and 60 down
    expect(goes(subject, { now, near: 117 })).toEqual(now);
    expect(goes(subject, { now, near: 116 })).toEqual({ left: 212, top: 300 });
    expect(goes(subject, { now, near: 117, around: [subject, box(600, 500, 100, 40)] })).not.toEqual(now);
  });

  it('is in the window and off its header, whatever there is no room for', () => {
    expect(goes(box(4, 4, 1016, 760), { now: { left: 700, top: 700 } })).toEqual({ left: 662, top: 606 });
    expect(goes(box(4, 4, 1016, 100), { now: { left: 0, top: 0 } })).toEqual({ left: 12, top: 116 });
    expect(goes(box(4, 700, 100, 60), { now: { left: 700, top: 700 } })).toEqual({ left: 116, top: 606 });
  });
});

describe('what is looked at', () => {
  let scope: EffectScope;
  const subject = shallowRef<Look>();
  const look = () => scope.run(() => useSight(subject))!;
  beforeEach(() => {
    fillInScreen();
    subject.value = undefined;
    scope = effectScope();
  });
  afterEach(() => {
    scope.stop();
    document.body.replaceChildren();
  });
  const lookAt = async (selector: string) => {
    subject.value = () => document.querySelector(selector) ?? undefined;
    await settle();
  };

  it('has the ring around it, which goes with it and stays where it was once it is gone', async () => {
    const sight = look();
    const thing = place(draw('<section></section>'), 100, 200, 300, 50);
    await lookAt('section');
    expect(sight.value).toEqual({ subject: box(95, 195, 310, 60), around: [box(95, 195, 310, 60)] });

    // Whatever moves it: a change of the page, or what goes on without one
    place(thing, 120, 200, 300, 50).className = 'moved';
    await settle();
    expect(sight.value.subject.left).toBe(115);
    place(thing, 140, 200, 300, 50).dispatchEvent(new Event('transitionend', { bubbles: true }));
    expect(sight.value.subject.left).toBe(135);

    thing.remove();
    await settle();
    expect(sight.value.subject.left).toBe(135);
  });

  it('is left as it was while nothing new is looked at', async () => {
    const sight = look();
    const thing = place(draw('<section></section>'), 100, 200, 300, 50);
    await lookAt('section');
    const before = sight.value;
    subject.value = undefined;
    place(thing, 0, 0, 10, 10).className = 'moved';
    await settle();
    expect(sight.value).toBe(before);
  });

  it('is in the window all around, where that ends with it', async () => {
    const sight = look();
    place(draw('<main></main>'), 0, 0, 1024, 768);
    await lookAt('main');
    expect(sight.value.subject).toEqual(box(4, 4, 1016, 760));
  });

  it('takes with it what it is a part of, and all that is open over the app', async () => {
    const sight = look();
    place(draw('<form><input></form>'), 100, 400, 500, 200);
    place(document.querySelector('input')!, 110, 410, 300, 20);
    await lookAt('input');
    const [field, form] = [box(105, 405, 310, 30), box(95, 395, 510, 210)];
    expect(sight.value).toEqual({ subject: field, around: [form] });

    place(draw('<div role="menu" data-state="open"></div>'), 100, 300, 80, 90);
    place(draw('<div role="menu" data-state="closed"></div>'), 700, 300, 80, 90);
    await settle();
    expect(sight.value).toEqual({ subject: field, around: [form, box(95, 295, 90, 100)] });
  });

  it('is only what a press opens, and not what is pressed for that', async () => {
    const sight = look();
    const bell = place(draw('<button aria-haspopup="dialog" aria-expanded="false"></button>'), 10, 60, 40, 40);
    const before = sight.value;
    await lookAt('button');
    expect(sight.value).toBe(before);

    const news = place(draw('<div role="dialog" data-state="open"></div>'), 60, 60, 300, 100);
    bell.setAttribute('aria-expanded', 'true');
    await settle();
    expect(sight.value.around).toContainEqual(box(55, 55, 310, 110));
    expect(news.isConnected).toBe(true);
  });
});
