// @vitest-environment jsdom
// What can be made of the text that is selected: its marks, its kind, a link and a colour
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import { ariaShortcut } from '@apackdev/sdk/utils/pure';
import TiptapBubbleMenu from '../../../src/components/tiptap/TiptapBubbleMenu.vue';
import { closeTexts, openText } from '../../_support/text-editor.ts';

let editor: Editor;
afterEach(() => {
  unmountAll();
  closeTexts();
  vi.unstubAllGlobals();
});

const PAGE = { mode: 'editor' } as const;
const MESSAGE = { mode: 'input', variant: 'chat' } as const;

/** Opens a text and selects the words `selected` in it, or all of it */
async function open(content: string, selected?: string, kind: Parameters<typeof openText>[1] = PAGE) {
  editor = openText(content, kind);
  await mount(TiptapBubbleMenu, { editor });
  // The bar joins the text a tick after it is drawn, and shows once the selection has stood for a moment
  await nextTick();
  editor.view.focus();
  if (selected) select(selected);
  else editor.commands.selectAll();
  await vi.waitFor(() => byRole('toolbar', 'Text formatting'));
}

function select(words: string) {
  editor.state.doc.descendants((node, pos) => {
    const at = node.text?.indexOf(words) ?? -1;
    if (at >= 0) editor.commands.setTextSelection({ from: pos + at, to: pos + at + words.length });
  });
}

const buttons = () =>
  Array.from(byRole('toolbar', 'Text formatting').querySelectorAll('button'), (button) => button.getAttribute('aria-label'));
const isPressed = (name: string) => byRole('button', name).getAttribute('aria-pressed') === 'true';
const isWriting = () => document.activeElement === editor.view.dom;
const choose = async (role: string, name: string) => {
  byRole(role, name).focus();
  await press('Enter');
  await settle();
};

it('offers what the text can have, which is less in a message than in a page', async () => {
  await open('<p>one two</p>');
  expect(buttons()).toEqual([
    'Text style: Text',
    'Bold',
    'Italic',
    'Underline',
    'Strikethrough',
    'Inline code',
    'Add link',
    'Text and background color',
  ]);
  const code = () => byRole('button', 'Inline code').getAttribute('aria-keyshortcuts');
  expect(code()).toBe(ariaShortcut('cmd+e'));
  unmountAll();

  await open('<p>one two</p>', undefined, MESSAGE);
  expect(buttons()).toEqual(['Bold', 'Italic', 'Underline', 'Inline code', 'Add link']);
  expect(code(), 'its key is the window’s there').toBeNull();
});

it('puts a mark on what is selected and takes it off again', async () => {
  await open('<p>one two</p>', 'two');
  byRole('button', 'Bold').click();
  await vi.waitFor(() => expect(isPressed('Bold')).toBe(true));
  expect(editor.getHTML()).toBe('<p>one <strong>two</strong></p>');
  byRole('button', 'Bold').click();
  await vi.waitFor(() => expect(isPressed('Bold')).toBe(false));
  expect(editor.getHTML()).toBe('<p>one two</p>');
});

it('gives the text the focus back with Escape', async () => {
  await open('<p>one two</p>', 'two');
  byRole('button', 'Italic').focus();
  await press('Escape');
  await vi.waitFor(() => expect(isWriting()).toBe(true));
});

describe('a link', () => {
  const field = () => document.querySelector<HTMLInputElement>('input[type="url"]');
  const write = async (address: string) => {
    field()!.value = address;
    field()!.dispatchEvent(new Event('input', { bubbles: true }));
    await press('Enter');
    if (document.activeElement === field()) field()!.form!.requestSubmit();
    await nextTick();
  };
  const PLAIN = '<p>one two</p>';
  const linkTo = (address: string) => `<p>one <a target="_blank" rel="noopener noreferrer nofollow" href="${address}">two</a></p>`;

  it('is made with an address, after which the text is written again', async () => {
    await open(PLAIN, 'two');
    await choose('button', 'Add link');
    expect(document.activeElement).toBe(field());
    await write('https://example.com/a');
    expect(editor.getHTML()).toBe(linkTo('https://example.com/a'));
    expect(field()).toBeNull();
    await vi.waitFor(() => expect(isWriting()).toBe(true));
  });

  it('refuses an address that would run something, and says so until another is written', async () => {
    await open(PLAIN, 'two');
    await choose('button', 'Add link');
    await write('javascript:alert(1)');
    expect(editor.getHTML()).toBe(PLAIN);
    expect(document.body.textContent).toContain("This address can't be used in a link");
    field()!.value = 'https://example.com';
    field()!.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
    expect(document.body.textContent).not.toContain("This address can't be used in a link");
  });

  it.each([
    ['its button', () => choose('button', 'Remove link')],
    ['an address that is emptied', () => write('')],
  ])('is taken away with %s', async (_, remove) => {
    await open(linkTo('https://example.com'), 'two');
    await choose('button', 'Edit link');
    expect(field()!.value).toBe('https://example.com');
    await remove();
    expect(editor.getHTML()).toBe(PLAIN);
    expect(field()).toBeNull();
  });

  it('is asked for over the text, which the taller bar would hide', async () => {
    let grow = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(changed: () => void) {
          grow = changed;
        }
        observe() {}
        disconnect() {}
      },
    );
    await open('<p>one two</p>', 'two');
    const bar = byRole('toolbar', 'Text formatting');
    const height = vi.spyOn(bar, 'offsetHeight', 'get').mockReturnValue(38);
    grow();
    await vi.waitFor(() => expect(bar.style.top).toBe(`${400 - 8 - 38}px`));
    byRole('button', 'Add link').click();
    height.mockReturnValue(75);
    grow();
    await vi.waitFor(() => expect(bar.style.top).toBe(`${400 - 8 - 75}px`));
  });

  it('is left as it is with Escape', async () => {
    await open(linkTo('https://example.com'), 'two');
    await choose('button', 'Edit link');
    field()!.value = 'https://example.com/other';
    field()!.dispatchEvent(new Event('input', { bubbles: true }));
    await press('Escape');
    expect(field()).toBeNull();
    expect(editor.getHTML()).toBe(linkTo('https://example.com'));
    await vi.waitFor(() => expect(isWriting()).toBe(true));
  });
});

describe('a kind of text', () => {
  it('is chosen from a list that says which it is', async () => {
    await open('<p>one two</p>', 'one two');
    await choose('button', 'Text style: Text');
    expect(byRole('menuitemcheckbox', 'Text').getAttribute('aria-checked')).toBe('true');
    await choose('menuitemcheckbox', 'Heading 2');
    expect(editor.getHTML()).toMatch(/^<h2>one two<\/h2>/);
    await vi.waitFor(() => byRole('button', 'Text style: Heading 2'));
  });

  it('is of several where they are selected together', async () => {
    await open('<h1>one</h1><p>two</p>');
    byRole('button', 'Text style: Multiple');
  });
});

describe('a colour', () => {
  const opener = 'Text and background color';

  it('is stored as the theme names it, and the text is written again', async () => {
    await open('<p>one two</p>', 'two');
    await choose('button', opener);
    expect(isPressed('Default text')).toBe(true);
    await choose('button', 'Red text');
    expect(editor.getHTML()).toBe('<p>one <span style="color: rgb(var(--tag-5));">two</span></p>');
    await vi.waitFor(() => expect(isWriting()).toBe(true));

    await choose('button', opener);
    expect([isPressed('Red text'), isPressed('Default text')]).toEqual([true, false]);
    await choose('button', 'Default text');
    expect(editor.getHTML()).toBe('<p>one two</p>');
  });

  it('is kept in what the text is written as', async () => {
    await open('<p>one two</p>', 'two');
    editor.commands.setMark('textColor', { color: 'rgb(var(--tag-5))' });
    const markdown = editor.storage.markdown.getMarkdown();
    expect(markdown).toBe('one <span style="color: rgb(var(--tag-5));">two</span>');
    editor.commands.setContent(markdown);
    expect(editor.storage.markdown.getMarkdown()).toBe(markdown);
  });

  it('is left behind by what comes from elsewhere, which would name one for its own page', async () => {
    await open('<p>one two</p>', 'two');
    const page = '<p><span style="color: rgb(0, 0, 0)">black</span> <b style="color: #333">bold</b></p>';
    editor.view.pasteHTML(page, new Event('paste') as ClipboardEvent);
    expect(editor.getHTML()).toBe('<p>one black <strong>bold</strong></p>');
  });

  it('can be put behind the text', async () => {
    await open('<p>one two</p>', 'two');
    await choose('button', opener);
    await choose('button', 'Yellow background');
    expect(editor.getAttributes('highlight').color).toBe('rgb(var(--tag-7) / 0.25)');
    await choose('button', opener);
    expect([isPressed('Yellow background'), isPressed('No background')]).toEqual([true, false]);
    await choose('button', 'No background');
    expect(editor.getHTML()).toBe('<p>one two</p>');
  });
});

it.each([
  ['kinds', 'Text style: Text'],
  ['colours', 'Text and background color'],
])('closes the list of %s when the text it is for is typed over', async (_, name) => {
  await open('<p>one two</p>', 'one');
  const opener = byRole('button', name);
  opener.click();
  await nextTick();
  expect(opener.getAttribute('aria-expanded')).toBe('true');

  editor.view.dispatch(editor.state.tr.insertText('x'));
  await nextTick();

  expect(opener.getAttribute('aria-expanded')).toBe('false');
});
