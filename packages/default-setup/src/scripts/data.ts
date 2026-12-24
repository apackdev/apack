// Actions over the rows of the app's data, of any type a pack keeps.
import { bool, choice, defineAction, json, number, optional, text, type IdOf } from '@apackdev/sdk/define';
import { availableModels } from '@apackdev/sdk/models';

const category = 'Data';

/** What a person has rows of. Any other type can be named too */
const TYPES = ['Thread', 'Message', 'Document', 'Turn', 'Flow', 'Script'];

const fields = json<Record<string, unknown>>({ label: 'Fields', help: 'What it holds, by name: { "title": "Plans" }' });

export const findRows = defineAction({
  id: 'find-rows',
  label: 'Find rows',
  description: 'The threads, pages or other rows that are as you say',
  category,
  params: {
    type: text({ label: 'Type', help: 'What they are. A page is a Document', suggestions: TYPES }),
    where: json<Record<string, unknown>>({
      label: 'Where',
      help: 'Fields, each with the value it has: { "status": "Open", "archived": false }. null is for one that is not there',
      default: {},
    }),
    search: optional(text({ label: 'Search for', help: 'Words in them. The best come first, unless you name an order' })),
    sort: optional(text({ label: 'Order by', help: 'A field: createdAt when you name none', suggestions: ['createdAt', 'updatedAt'] })),
    isDescending: bool({ label: 'Newest or largest first', default: true }),
    limit: number({ label: 'At most', min: 1, max: 1000, step: 1, default: 20 }),
  },
  output: { rows: json({ label: 'Rows' }), count: number({ label: 'How many' }) },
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
  description: 'Keeps something new, of any type. A page is better made with “Add a page”, which gives it a place',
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
  description: 'Gives a row other values for the fields you name',
  category,
  params: {
    id: optional(text({ label: 'Row', help: 'Its id, as an earlier step or the event has it' })),
    fields,
    ifMissing: choice({
      label: 'When there is no such row',
      options: { fail: 'Fail', skip: 'Go on', create: 'Create one' },
      default: 'fail',
    }),
    type: optional(text({ label: 'Type of a new one', suggestions: TYPES })),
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
    if (ifMissing === 'fail') throw new Error(id ? `There is no row ${id}` : 'It was given no row to change');
    if (!type) throw new Error('Say which type a new row is of');
    return { ...query.ids(create(type, fields)).pickOne(), updated: false, created: true };
  },
});

export const askData = defineAction({
  id: 'ask-data',
  label: 'Ask the data a question',
  description: 'Has an agent write a query for a question in words, and answers what that finds. It changes nothing',
  category,
  params: {
    question: text({ label: 'Question', help: '“Which threads did I leave open for more than a week?”', multiline: true }),
    model: optional(
      text({
        label: 'Model',
        help: 'Writes the query with your API key. Your agent does when you name none',
        suggestions: availableModels.map(({ id }) => id),
      }),
    ),
  },
  output: { query: text({ label: 'The query it wrote' }), rows: json({ label: 'What it found' }) },
  run({ params, services, signal }) {
    return services.data.ask(params.question, { model: params.model, signal });
  },
});
