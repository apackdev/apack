// @vitest-environment jsdom
// Code in a text: the button that copies it, what loads the languages it is coloured by, and what is read again as it changes
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { byRole, press } from '@apackdev/sdk/testing/fe';

const load = vi.hoisted(() => ({ times: 0, fails: false, read: [] as string[] }));
vi.mock('lowlight', async (importOriginal) => {
  const { common, createLowlight } = await importOriginal<typeof import('lowlight')>();
  return {
    common,
    createLowlight(grammars: typeof common) {
      load.times++;
      if (load.fails) throw new Error('no such file');
      const known = createLowlight(grammars);
      const highlight: typeof known.highlight = (language, text) => {
        load.read.push(text);
        return known.highlight(language, text);
      };
      return { ...known, highlight };
    },
  };
});

const editors: Editor[] = [];
beforeEach(() => {
  vi.resetModules();
  Object.assign(load, { times: 0, fails: false, read: [] });
});
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function open(content: string) {
  const { CodeBlockCopy } = await import('../../../../src/components/tiptap/extensions/internal/code-block-copy.ts');
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [StarterKit.configure({ codeBlock: false }), CodeBlockCopy],
    content,
  });
  editors.push(editor);
  return editor;
}
const code = (text: string, language = 'ts') => `<pre><code class="language-${language}">${text}</code></pre>`;
/** What is in colour in a text, with what it is */
const colors = (editor: Editor) =>
  Array.from(editor.view.dom.querySelectorAll('code span'), (part) => [part.textContent, part.className.replaceAll('hljs-', '')]);

it('is copied as it is now by its button, which writes nothing in it', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const editor = await open(code('const a = 1'));
  await vi.waitFor(() => expect(colors(editor)).toHaveLength(2));
  editor.commands.insertContentAt(1 + 'const a = 1'.length, '2');
  const text = editor.getText();

  byRole('button', 'Copy the code').focus();
  await press('Enter');
  expect(writeText.mock.calls).toEqual([['const a = 12']]);
  await vi.waitFor(() => byRole('button', 'Copied'));
  expect(editor.getText()).toBe(text);
});

it('loads the languages for the first text with code in it, and for no other', async () => {
  const editor = await open('<p>Hello</p>');
  editor.commands.insertContent('<p>there</p>');
  // As many turns as the loading of a module that is there already takes
  await import('lowlight');
  expect(load.times).toBe(0);

  editor.commands.setContent(`<p>Look:</p>${code('const a = 1')}`);
  expect(editor.view.dom.querySelector('code')?.textContent).toBe('const a = 1');
  await vi.waitFor(() =>
    expect(colors(editor)).toEqual([
      ['const', 'keyword'],
      ['1', 'number'],
    ]),
  );

  const second = await open(code('let b'));
  expect(colors(second)).toEqual([['let', 'keyword']]);
  expect(load.times).toBe(1);
});

it('changes nothing in the text it colours', async () => {
  const editor = await open(code('const a = 1'));
  const changed = vi.fn();
  editor.on('update', changed);
  await vi.waitFor(() => expect(colors(editor)).toHaveLength(2));
  expect(changed).not.toHaveBeenCalled();
});

it('reads only the code that changed again', async () => {
  const editor = await open(`${code('const a = 1')}<p>and</p>${code('let b')}`);
  await vi.waitFor(() => expect(load.read).toEqual(['const a = 1', 'let b']));

  editor.commands.insertContentAt(1 + 'const a = 1'.length, '2');
  expect(load.read).toEqual(['const a = 1', 'let b', 'const a = 12']);
  expect(colors(editor)).toEqual([
    ['const', 'keyword'],
    ['12', 'number'],
    ['let', 'keyword'],
  ]);

  // What is around a change moves with its colours
  editor.commands.insertContentAt(0, '<p>First</p>');
  expect(load.read).toHaveLength(3);
  expect(colors(editor)).toHaveLength(3);

  // Whatever is done to a block, its colours are those of what it says then
  const block = (n: number) => {
    const found: { from: number; to: number }[] = [];
    editor.state.doc.forEach((node, at) => node.type.name === 'codeBlock' && found.push({ from: at, to: at + node.nodeSize }));
    return found[n]!;
  };
  const secondOf = [
    ['let', 'keyword'],
    ['1', 'number'],
  ];
  editor.commands.insertContentAt(block(1).to - 1, ' = 1');
  expect(colors(editor).slice(2)).toEqual(secondOf);
  editor.commands.deleteRange({ from: block(0).from + 1, to: block(0).from + 1 + 'const '.length });
  expect(colors(editor)).toEqual([['12', 'number'], ...secondOf]);
  editor
    .chain()
    .setTextSelection(block(0).from + 1)
    .updateAttributes('codeBlock', { language: 'json' })
    .run();
  expect(load.read.at(-1)).toBe('a = 12');
  editor.commands.deleteRange(block(0));
  expect(colors(editor)).toEqual(secondOf);
});

it('guesses the language of code that names none it knows', async () => {
  const editor = await open(code('SELECT name FROM users WHERE id = 1', 'nobody-knows'));
  await vi.waitFor(() => expect(colors(editor)).toContainEqual(['SELECT', 'keyword']));
});

it('shows code in one colour where the languages can not be loaded', async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  load.fails = true;
  const editor = await open(code('const a = 1'));
  await vi.waitFor(() => expect(warned).toHaveBeenCalledOnce());
  expect(editor.getText()).toBe('const a = 1');
  expect(colors(editor)).toEqual([]);
});
