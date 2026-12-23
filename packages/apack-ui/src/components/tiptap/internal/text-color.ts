import { Mark } from '@tiptap/core';

const OF_THEME = /^rgb\(var\(--tag-[1-9]\)\)$/;

/** The colour of a text, which is one of the theme's: they can be read in both. What is pasted leaves its own colours behind */
export const TextColor = Mark.create({
  name: 'textColor',
  addAttributes: () => ({ color: { default: null, renderHTML: ({ color }) => ({ style: `color: ${color}` }) } }),
  parseHTML: () => [{ style: 'color', getAttrs: (color) => OF_THEME.test(color) && { color } }],
  renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes, 0],
});
