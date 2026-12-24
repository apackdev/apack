// The address of a page, typed: what is suggested and completed on the way, and where each key leads
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextTick, reactive } from 'vue';
import AddressField from '#features/browser/fe/components/AddressField.vue';
import type { Suggestion } from '#features/browser/fe/tabs.ts';
import { input, mount, press, unmountAll } from '../../../_support/page.ts';

const PAGES: Suggestion[] = [
  { url: 'https://www.example.com/docs', title: 'Docs', icon: '' },
  { url: 'https://other.example/', title: 'Other', icon: '' },
];

let given: { address: string; suggestions: Suggestion[] };
let said: [what: string, of?: string][];
let field: HTMLInputElement;

beforeEach(async () => {
  said = [];
  const says = (what: string) => (of?: string) => said.push([what, of]);
  given = reactive({
    address: 'https://here.example/',
    suggestions: [],
    onType: says('type'),
    onGo: says('go'),
    onOpen: says('open'),
    onLeave: says('leave'),
  });
  await mount(AddressField, given);
  field = input('Address');
});
afterEach(unmountAll);

async function type(text: string, how: InputEventInit = { inputType: 'insertText' }) {
  field.focus();
  field.value = text;
  field.dispatchEvent(new InputEvent('input', { bubbles: true, ...how }));
  await nextTick();
}
/** Types with these pages to suggest */
async function typeAmong(pages: Suggestion[], ...typed: Parameters<typeof type>) {
  given.suggestions = pages;
  await type(...typed);
}
const marked = () => field.value.slice(field.selectionStart!, field.selectionEnd!);
const options = () => Array.from(document.querySelectorAll<HTMLElement>('[role=option]'));
const chosen = () => options().findIndex((option) => option.getAttribute('aria-selected') === 'true');
/** What was said, but for what was typed */
const done = () => said.filter(([what]) => what !== 'type');

it('says where the page is, but for what is typed until it is left', async () => {
  expect(field.value).toBe('https://here.example/');
  given.address = 'https://next.example/';
  await nextTick();
  expect(field.value).toBe('https://next.example/');

  await type('so');
  given.address = 'https://later.example/';
  await nextTick();
  expect(field.value).toBe('so');
  // Another window has the keyboard, and this one gets it back where it was
  field.dispatchEvent(new FocusEvent('blur'));
  await nextTick();
  expect(field.value).toBe('so');

  field.blur();
  await nextTick();
  expect(field.value).toBe('https://later.example/');
  expect(said).toEqual([
    ['type', 'so'],
    ['type', ''],
  ]);
});

it('is selected by the click into it, where the next one places the cursor, and what a drag goes over by the drag', async () => {
  /** What a browser does with a press, a move and a letting go */
  const drag = (from: number, to: number) => {
    field.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    field.focus();
    field.setSelectionRange(from, to);
    field.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };
  drag(5, 5);
  expect(marked()).toBe('https://here.example/');
  drag(5, 5);
  expect([field.selectionStart, field.selectionEnd]).toEqual([5, 5]);

  field.blur();
  drag(8, 12);
  expect(marked()).toBe('here');
});

describe('what is typed', () => {
  it('leads to the address it is, or else to a search for it', async () => {
    await type('example.com/a');
    await press('Enter');
    await type('two words');
    await press('Enter');
    expect(done()).toEqual([
      ['go', 'https://example.com/a'],
      ['go', 'https://www.google.com/search?q=two%20words'],
    ]);
    expect(document.activeElement, 'the page has the keyboard next').toBe(document.body);
  });

  it('leads nowhere when it is nothing', async () => {
    await type('  ');
    await press('Enter');
    expect(done()).toEqual([]);
  });

  it('opens in a tab of its own with the command key, once however long it is held, or with the middle button', async () => {
    await type('example.com');
    await press('Enter', { metaKey: true });
    await type('example.com');
    await press('Enter', { ctrlKey: true, repeat: true });
    expect(done()).toEqual([['open', 'https://example.com']]);

    field.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }));
    expect(done()).toEqual([
      ['open', 'https://example.com'],
      ['open', 'https://example.com'],
    ]);
  });
});

describe('the likeliest address', () => {
  it('is written behind what is typed, marked so that typing on replaces it, and is where Enter leads', async () => {
    await typeAmong(PAGES, 'exa');
    expect([field.value, marked()]).toEqual(['example.com/docs', 'mple.com/docs']);

    // The letter it had next: the same address, and less of it marked
    await type('exam');
    expect([field.value, marked()]).toEqual(['example.com/docs', 'ple.com/docs']);

    await press('Enter');
    expect(done(), 'to the page itself, not to a guess at its address').toEqual([['go', 'https://www.example.com/docs']]);
  });

  it('isn’t written when something was taken away, in a word still being composed, or when it begins otherwise', async () => {
    await typeAmong(PAGES, 'exam', { inputType: 'deleteContentBackward' });
    expect(field.value).toBe('exam');
    await press('Enter');
    expect(done()).toEqual([['go', 'https://www.google.com/search?q=exam']]);

    await type('exam', { inputType: 'insertCompositionText', isComposing: true });
    expect(field.value).toBe('exam');
    await type('docs');
    expect(field.value, 'which fits its title').toBe('docs');
  });

  it.each([
    ['End', false],
    ['Tab', true],
  ])('is taken as typed with %s', async (key, isTaken) => {
    await typeAmong(PAGES, 'exa');
    said = [];
    expect(await press(key)).toBe(isTaken);
    expect(said).toEqual([['type', 'example.com/docs']]);
    expect([field.value, document.activeElement]).toEqual(['example.com/docs', field]);
  });
});

describe('the pages suggested', () => {
  it('are gone through with the arrows, back to what was typed', async () => {
    await typeAmong(PAGES, 'o');
    expect([options().map((option) => option.textContent), chosen()]).toEqual([['Docsexample.com/docs', 'Otherother.example/'], -1]);

    await press('ArrowDown');
    expect([chosen(), field.value]).toEqual([0, 'https://www.example.com/docs']);
    await press('ArrowDown');
    await press('ArrowDown');
    expect([chosen(), field.value], 'no further than the last').toEqual([1, 'https://other.example/']);
    expect(field.getAttribute('aria-activedescendant')).toBe(options()[1].id);
    await press('ArrowUp');
    await press('ArrowUp');
    expect([chosen(), field.value.slice(0, 1)]).toEqual([-1, 'o']);

    await press('ArrowDown');
    await press('Enter');
    expect(done()).toEqual([['go', 'https://www.example.com/docs']]);
  });

  it('are clicked, and the field is left with it', async () => {
    await typeAmong(PAGES, 'o');
    options()[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    await nextTick();
    expect(done()).toEqual([['go', 'https://other.example/']]);
    expect([options(), document.activeElement]).toEqual([[], document.body]);
  });

  it('go with Escape, which backs out of the field when there are none', async () => {
    await typeAmong(PAGES, 'zzz');
    await press('Escape');
    expect([options(), field.value, done()]).toEqual([[], 'zzz', []]);

    await press('Escape');
    expect([field.value, done()]).toEqual(['https://here.example/', [['leave', undefined]]]);
  });

  it('aren’t shown before something is typed', async () => {
    given.suggestions = PAGES;
    field.focus();
    await nextTick();
    expect(options()).toEqual([]);
    expect(field.getAttribute('aria-expanded')).toBe('false');
  });
});
