// Actions over the pages.
import { defineAction, list, optional, text } from '@apackdev/sdk/define';

const category = 'Pages';

export const readPage = defineAction({
  id: 'read-page',
  label: 'Read a page',
  description: 'Its title, its text and the tasks under it',
  category,
  params: { page: text({ label: 'Page', help: 'By its id, or by its number as DOC-12' }) },
  output: {
    id: text({ label: 'Its id' }),
    title: text({ label: 'Title' }),
    text: text({ label: 'Text' }),
    tags: list(text(), { label: 'Tags' }),
  },
  run({ params, services }) {
    const page = services.pages.find(params.page);
    if (!page) throw new Error(`There is no page ${params.page}`);
    return { id: page.id, title: page.title || 'Untitled', text: services.pages.asText(page.id) ?? '', tags: page.tags };
  },
});

export const addPage = defineAction({
  id: 'add-page',
  label: 'Add a page',
  description: 'Makes a page, under another or at the end of the top',
  category,
  params: {
    title: text({ label: 'Title' }),
    content: optional(text({ label: 'Text', help: 'In markdown', multiline: true })),
    under: optional(text({ label: 'Under the page', help: 'By its id, or by its number as DOC-12' })),
    tags: list(text(), { label: 'Tags', default: [] }),
  },
  output: { id: text({ label: 'Its id' }), title: text({ label: 'Title' }) },
  run({ params, services }) {
    const { title, content = '', under, tags } = params;
    const above = under ? services.pages.find(under) : undefined;
    if (under && !above) throw new Error(`There is no page ${under}`);
    return { id: services.pages.add({ title, content, tags }, { target: above?.id }), title };
  },
});
