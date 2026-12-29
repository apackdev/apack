// @vitest-environment jsdom
// Where a tour's ring and card are, in a window of 1024 by 768
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { effectScope, shallowRef, type EffectScope } from 'vue';
import { settle } from '@apackdev/sdk/testing/fe';
import { part, type Find } from '#extensions/tour/fe/find.ts';
import { cornerFor, useRing } from '#extensions/tour/fe/place.ts';
import { draw, fillInScreen, place } from './_support/screen.ts';

beforeEach(fillInScreen);
afterEach(() => document.body.replaceChildren());

describe('the card', () => {
  const CARD = { width: 400, height: 200 };
  const corners = { bottomRight: { right: 24, bottom: 24 }, bottomLeft: { left: 96, bottom: 24 }, topRight: { right: 24, top: 56 } };

  it('is where it hides least of what is talked of', () => {
    expect(cornerFor(CARD, [])).toEqual(corners.bottomRight);
    expect(cornerFor(CARD, [{ left: 500, top: 400, width: 500, height: 300 }])).toEqual(corners.bottomLeft);
    // All that is below, and a little of what is above on the left
    const below = [
      { left: 0, top: 300, width: 1024, height: 468 },
      { left: 0, top: 0, width: 200, height: 100 },
    ];
    expect(cornerFor(CARD, below)).toEqual(corners.topRight);
  });

  it('stays in its corner where another one is no better', () => {
    expect(cornerFor(CARD, [], corners.bottomLeft)).toEqual(corners.bottomLeft);
    expect(cornerFor(CARD, [{ left: 0, top: 500, width: 200, height: 268 }], corners.bottomLeft)).toEqual(corners.bottomRight);
  });
});

describe('the ring', () => {
  let scope: EffectScope;
  beforeEach(() => {
    scope = effectScope();
  });
  afterEach(() => scope.stop());

  it('is around what is talked of, goes with it, and stays where it was once nothing is', async () => {
    const about = shallowRef<Find>();
    const ring = scope.run(() => useRing(about))!;
    expect(ring.value).toEqual({ left: 512, top: 384, width: 0, height: 0 });

    const thing = place(draw('<section></section>'), 100, 200, 300, 50);
    about.value = part('section');
    await settle();
    expect(ring.value).toEqual({ left: 95, top: 195, width: 310, height: 60 });

    // Whatever moves it: a change of the page, or what goes on without one
    place(thing, 120, 200, 300, 50).className = 'moved';
    await settle();
    expect(ring.value.left).toBe(115);
    place(thing, 140, 200, 300, 50).dispatchEvent(new Event('transitionend', { bubbles: true }));
    expect(ring.value.left).toBe(135);

    about.value = undefined;
    await settle();
    place(thing, 0, 0, 10, 10).className = '';
    await settle();
    expect(ring.value.left).toBe(135);
  });

  it('is in the window all around, where that ends with what it is about', async () => {
    place(draw('<main></main>'), 0, 0, 1024, 768);
    const about = shallowRef<Find>();
    const ring = scope.run(() => useRing(about))!;
    about.value = part('main');
    await settle();
    expect(ring.value).toEqual({ left: 4, top: 4, width: 1016, height: 760 });
  });
});
