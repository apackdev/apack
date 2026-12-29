// @vitest-environment jsdom
// How a tour finds what it presses: by what a person knows it by, as soon as it is there
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { appears, button, holding, named, part, row } from '#extensions/tour/fe/find.ts';
import { draw, fillInScreen } from './_support/screen.ts';

const over = new AbortController();
beforeEach(fillInScreen);
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('finds a control by its label, or by the words on it where it has none', () => {
  draw(`
    <nav aria-label="Views"><button id="code" aria-label="Code"><b>Not this</b></button></nav>
    <button id="hidden" hidden>Send</button>
    <button id="send">
      Send   it
      now
    </button>
    <div role="radio" id="answer">The station's</div>
    <div role="option" id="page">How a tide is worked out  Tideline</div>
    <p id="text" aria-label="Note">The sum of its waves</p>
  `);
  const found = [
    named('nav[aria-label="Views"] button', 'Code'),
    button('Send it now'),
    button("The station's"),
    row(/^How a tide/),
    holding('p', 'sum of its'),
    part('nav button'),
  ].map((find) => find()?.id);
  expect(found).toEqual(['code', 'send', 'answer', 'page', 'text', 'code']);
});

it('passes over what is not to be seen, and what is only called like it', () => {
  draw('<main><button hidden>Approve</button><button>Approve all</button></main>');
  expect(button('Approve')()).toBeUndefined();
});

it.each([
  ['comes later', () => draw('<button>Approve</button>')],
  ['is shown later', () => document.querySelector('button')!.removeAttribute('hidden')],
  ['is named later', () => document.querySelector('b')!.replaceChildren('Approve')],
])('waits for what %s', async (_how, change) => {
  draw('<main><button hidden>Approve</button><button><b>Wait</b></button></main>');
  const found = vi.fn();
  void appears(button('Approve'), over.signal).then(found);
  await settle();
  expect(found).not.toHaveBeenCalled();
  change();
  await settle();
  expect(found).toHaveBeenCalledWith(expect.objectContaining({ textContent: 'Approve' }));
});

it('gives up on what never comes, once the page has stayed as it is for a while', async () => {
  vi.useFakeTimers();
  const failed = vi.fn();
  appears(button('Approve'), over.signal).catch(failed);
  await vi.advanceTimersByTimeAsync(19_000);
  draw('<p>The agent still writes</p>');
  await vi.advanceTimersByTimeAsync(19_000);
  expect(failed).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(failed).toHaveBeenCalledWith(new Error('There is no button, [role="radio"] Approve'));
});

it('waits no longer once the tour is over', async () => {
  const ending = new AbortController();
  const waiting = appears(button('Approve'), ending.signal);
  ending.abort();
  await expect(waiting).rejects.toBe(ending.signal.reason);
  await expect(appears(button('Approve'), ending.signal)).rejects.toBe(ending.signal.reason);
});
