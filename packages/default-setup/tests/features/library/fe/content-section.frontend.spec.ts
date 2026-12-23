// One section of a document: each kind is drawn in its own editor, and what is typed there comes back as that section.
import { afterEach, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import type { ContentSection } from '@apackdev/sdk';
import { mount, unmountAll } from '../../../_support/page.ts';

/** Stands in for an editor jsdom can't draw: a plain text box with what the editor is given, and told, as `text` */
const textBox = vi.hoisted(() => ({ make: (_text: string): unknown => undefined }));
vi.mock('@apackdev/ui/design/CodeEditor', () => ({ default: textBox.make('value') }));
vi.mock('@apackdev/ui/components/tiptap/TiptapEditor', () => ({ default: textBox.make('modelValue') }));
textBox.make = (text) =>
  defineComponent({
    props: [text],
    emits: [`update:${text}`],
    setup:
      (props, { emit }) =>
      () =>
        h('textarea', {
          value: (props as Record<string, unknown>)[text],
          onInput: (event: Event) => emit(`update:${text}`, (event.target as HTMLTextAreaElement).value),
        }),
  });
const { default: ContentSectionEditor } = await import('#features/library/fe/components/content-sections/ContentSectionEditor.vue');

afterEach(unmountAll);

const sections: Array<[ContentSection, box: string, ContentSection]> = [
  [
    { type: 'field', fields: [{ key: 'Size', value: 'old' }] },
    'input[aria-label="Value"]',
    { type: 'field', fields: [{ key: 'Size', value: 'new' }] },
  ],
  [{ type: 'list', items: ['old', 'kept'] }, 'input[type="text"]', { type: 'list', items: ['new', 'kept'] }],
  [{ type: 'markdown', text: 'old' }, 'textarea', { type: 'markdown', text: 'new' }],
  [{ type: 'text', text: 'old' }, 'textarea', { type: 'text', text: 'new' }],
  [{ type: 'code', text: 'old', language: 'python' }, 'textarea', { type: 'code', text: 'new', language: 'python' }],
];

it.each(sections)('gives back a $type section with what was typed in it', async (section, box, typed) => {
  const updates: ContentSection[] = [];
  await mount(ContentSectionEditor, { section, onUpdate: (update: ContentSection) => updates.push(update) });

  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(box)!;
  expect(input.value).toBe('old');
  input.value = 'new';
  input.dispatchEvent(new Event('input', { bubbles: true }));

  expect(updates).toEqual([typed]);
});
