// Actions over the pages.
import { defineAction, list, optional, text } from '@apackdev/sdk/define';

const category = 'Pages';

export const readPage = defineAction({
  id: 'read-page',
  label: 'Read a page',
  description: "Gets a page's title and tags, and its text with the tasks under it",
  category,
  params: { page: text({ label: 'Page', help: 'Its ID, or its number, such as DOC-12' }) },
  output: {
    id: text({ label: 'ID' }),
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
  description: 'Creates a page, under another one or at the end of the top level',
  category,
  params: {
    title: text({ label: 'Title' }),
    content: optional(text({ label: 'Text', help: 'In Markdown', multiline: true })),
    under: optional(text({ label: 'Parent page', help: 'Its ID, or its number, such as DOC-12' })),
    tags: list(text(), { label: 'Tags', default: [] }),
  },
  output: { id: text({ label: 'ID' }), title: text({ label: 'Title' }) },
  run({ params, services }) {
    const { title, content = '', under, tags } = params;
    const above = under ? services.pages.find(under) : undefined;
    if (under && !above) throw new Error(`There is no page ${under}`);
    return { id: services.pages.add({ title, content, tags }, { target: above?.id }), title };
  },
});
