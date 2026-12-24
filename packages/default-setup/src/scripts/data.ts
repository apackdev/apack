// Actions over the rows of the app's data, of any type a pack keeps.
import { bool, choice, defineAction, json, number, optional, text, type IdOf } from '@apackdev/sdk/define';
import { availableModels } from '@apackdev/sdk/utils/pure';

const category = 'Data';

/** What a person has rows of. Any other type can be named too */
const TYPES = ['Thread', 'Message', 'Document', 'Turn', 'Flow', 'Script'];

const fields = json<Record<string, unknown>>({ label: 'Fields', help: `The row's values, by name: { "title": "Plans" }` });

export const findRows = defineAction({
  id: 'find-rows',
  label: 'Find rows',
  description: 'Finds threads, pages or other rows that match',
  category,
  params: {
    type: text({ label: 'Type', help: 'The kind of row. A page is a Document', suggestions: TYPES }),
    where: json<Record<string, unknown>>({
      label: 'Where',
      help: `Fields and the values to match: { "status": "Open", "archived": false }. Use null for a field that isn't set`,
      default: {},
    }),
    search: optional(text({ label: 'Search for', help: 'Words to find. The best matches come first, unless you set an order' })),
    sort: optional(text({ label: 'Order by', help: 'A field. The default is createdAt', suggestions: ['createdAt', 'updatedAt'] })),
    isDescending: bool({ label: 'Newest or largest first', default: true }),
    limit: number({ label: 'At most', min: 1, max: 1000, step: 1, default: 20 }),
  },
  output: { rows: json({ label: 'Rows' }), count: number({ label: 'Count' }) },
  run({ params, services }) {
    const { type, where, search, sort, isDescending, limit } = params;
    let found = services.data.query(type);
    if (search) found = found.search(search);
    for (const [field, value] of Object.entries(where)) {
      if (value === null) found = found.lacks(field);
      else if (value !== false) found = found.where(field, value);
      else {
        // Most rows that are not something don't say so: they don't have the field
        const are = new Set(services.data.query(type).where(field, true).ids());
        found = found.within(found.ids().filter((id) => !are.has(id)));
      }
    }
    if (sort || !search) found = found.orderBy(sort ?? 'createdAt', isDescending ? 'desc' : 'asc');
    const rows = found.limit(limit).pickAll();
    return { rows, count: rows.length };
  },
});

export const createRow = defineAction({
  id: 'create-row',
  label: 'Create a row',
  description: 'Creates a row of any type. For a page, use “Add a page”, which also gives it a place in the list',
  category,
  params: { type: text({ label: 'Type', suggestions: TYPES }), fields },
  run({ params, services }) {
    const id = services.data.create(params.type, params.fields);
    return services.data.query.ids(id).pickOne();
  },
});

export const changeRow = defineAction({
  id: 'change-row',
  label: 'Change a row',
  description: 'Changes the fields you name and leaves the others',
  category,
  params: {
    id: optional(text({ label: 'Row', help: 'Its ID, from an earlier step or the event' })),
    fields,
    ifMissing: choice({
      label: "If the row doesn't exist",
      options: { fail: 'Fail', skip: 'Continue', create: 'Create it' },
      default: 'fail',
    }),
    type: optional(text({ label: 'Type of the new row', suggestions: TYPES })),
  },
  run({ params, services }) {
    const { fields, ifMissing, type } = params;
    const { query, create, update } = services.data;
    const id = params.id as IdOf | undefined;
    if (id && query.ids(id).exists()) {
      update(id, fields);
      return { ...query.ids(id).pickOne(), updated: true };
    }
    if (ifMissing === 'skip') return { updated: false };
    if (ifMissing === 'fail') throw new Error(id ? `There is no row with the ID ${id}` : 'No row was given');
    if (!type) throw new Error('Set the type of the new row');
    return { ...query.ids(create(type, fields)).pickOne(), updated: false, created: true };
  },
});

export const askData = defineAction({
  id: 'ask-data',
  label: 'Ask a question about your data',
  description: 'An agent turns your question into a query and returns what it finds. Nothing is changed',
  category,
  params: {
    question: text({ label: 'Question', help: '“Which threads did I leave open for more than a week?”', multiline: true }),
    model: optional(
      text({
        label: 'Model',
        help: "Writes the query with your API key. If you don't set one, your agent writes it",
        suggestions: availableModels.map(({ id }) => id),
      }),
    ),
  },
  output: { query: text({ label: 'Query' }), rows: json({ label: 'Rows' }) },
  run({ params, services, signal }) {
    return services.data.ask(params.question, { model: params.model, signal });
  },
});
