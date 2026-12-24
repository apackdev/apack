// What the console's editor is filled with: where a person starts, code for something chosen from the list of what the
// database holds, and examples to change. Every name in them is one this database has.
import type { CodeRequest, DataCatalog } from './data.ts';

/** Something the database holds, as the list beside the page names it */
export interface CatalogItem {
  readonly kind: 'type' | 'field' | 'relation';
  readonly name: string;
}

export interface CodeExample {
  readonly title: string;
  readonly text: string;
  readonly code: string;
}

/** `value` as a script writes it, in the quotes the examples have */
const quoted = (value: string) => `'${value.replaceAll('\\', '\\\\').replaceAll("'", String.raw`\'`)}'`;

/** The type with the most rows, which has something to show. The app's own types are always there, whatever packs are not */
const busiest = ({ types }: DataCatalog) => types.toSorted((a, b) => b.rows - a.rows)[0]!.name;

/** Code that shows some of what was chosen */
export function codeFor({ kind, name }: CatalogItem): string {
  switch (kind) {
    case 'type':
      return `return query(${quoted(name)}).reverse().limit(20).pickAll();\n`;
    case 'field':
      return `return query.all().has(${quoted(name)}).limit(20).pick([${quoted(name)}]);\n`;
    case 'relation':
      return `// Rows linked to others by ${name}: how many each is linked to, and the first of them
const links = Map.groupBy(findRelations({ kind: ${quoted(name)} }), (link) => link.source);
return [...links].slice(0, 20).map(([id, to]) => ({
  ...getRow(id),
  links: to.length,
  first: to.slice(0, 5).map((link) => link.target),
}));
`;
  }
}

/** What the editor holds before a person wrote anything */
export function firstCode(kind: CodeRequest['kind'], catalog: DataCatalog): string {
  const type = quoted(busiest(catalog));
  if (kind === 'query')
    return `// The body of a function: what it returns is shown below
return query(${type}).reverse().limit(10).pickAll();

// What a query is made of, in this order:
//   what to find    has('label')  lacks('label')  where('label', 'Main')
//   what it leads to    out('contains')  in('contains')  ofType('Message')
//   which of them   orderBy('label', 'desc')  reverse()  distinct()  limit(20)
//   what to answer  pickAll()  pick(['label'])  pickOne()  ids()  first()  count()  exists()  explain()
`;
  return `// As a query, and it can write. All of it is one change: when the code throws, nothing it wrote is kept
const id = query(${type}).reverse().first();
return id && getRow(id);

// What writes:
//   create(${type}, { … }).id()
//   write(id).set('field', value)  .setMany({ … })  .delete('field')
//   write(id).link('contains', other)  .unlink('contains', other)
//   write(id).destroy()
`;
}

/** What rows are linked to, by the kind of link there is most of */
function linkExamples({ relations }: DataCatalog): CodeExample[] {
  const [linked] = relations.toSorted((a, b) => b.count - a.count);
  if (!linked) return [];
  const kind = quoted(linked.kind);
  const first = `const [link] = findRelations({ kind: ${kind} });
if (!link) return 'No row is linked by ${linked.kind} yet';`;
  return [
    {
      title: 'What a row leads to',
      text: `The rows that the first row with a link of ${linked.kind} is linked to`,
      code: `${first}
return query.ids(link.source).out(${kind}).pickAll();
`,
    },
    {
      title: 'What leads to a row',
      text: `The rows that have a link of ${linked.kind} to the first one it leads to`,
      code: `${first}
return query.ids(link.target).in(${kind}).pickAll();
`,
    },
    {
      title: 'Rows with something counted',
      text: `Rows with a link of ${linked.kind}, each with how many it has`,
      code: `const links = Map.groupBy(findRelations({ kind: ${kind} }), (link) => link.source);
return [...links].slice(0, 20).map(([id, to]) => ({ ...getRow(id), links: to.length }));
`,
    },
  ];
}

/**
 * Examples over what is there. Those that write keep to pages called “Console example”, which nobody's own is, where a pack has
 * pages. The last deletes them
 */
export function examplesOf(kind: CodeRequest['kind'], catalog: DataCatalog): CodeExample[] {
  const type = busiest(catalog);
  if (kind === 'query')
    return [
      {
        title: 'The newest rows',
        text: `The last ten of ${type}, with all their fields`,
        code: codeFor({ kind: 'type', name: type }).replace('limit(20)', 'limit(10)'),
      },
      {
        title: 'Rows of each type',
        text: 'How many there are, the most first',
        code: `return catalog().types.toSorted((a, b) => b.count - a.count).map(({ name, count }) => ({ name, count }));\n`,
      },
      ...linkExamples(catalog),
      {
        title: 'How a query finds its rows',
        text: 'The index each step read, how many rows it looked at and how many it kept',
        code: `return query(${quoted(type)}).orderBy('createdAt', 'desc').limit(20).explain();\n`,
      },
    ];
  return [...catalog.roles.slice(0, 1).map(roleExample), ...(catalog.types.some(({ name }) => name === 'Document') ? PAGE_EXAMPLES : [])];
}

const roleExample = (role: string): CodeExample => ({
  title: 'Give a role to one row alone',
  text: `Who has the role ${role} keeps it. Name another row here to move it`,
  code: `const holders = query.all().withRole(${quoted(role)}).ids();
const next = holders[0];
if (!next) return 'No row has this role yet';
write(next).grantExclusive(${quoted(role)}, holders);
return { before: holders, now: query.all().withRole(${quoted(role)}).ids() };
`,
});

const PAGE_EXAMPLES: readonly CodeExample[] = [
  {
    title: 'Add rows and link them',
    text: 'A page with another under it',
    code: `const outer = create('Document', { title: 'Console example' }).id();
const inner = create('Document', { title: 'Console example', content: 'Under the other one' }).id();
write(outer).link('has_page', inner);
return { outer: getRow(outer), inner: getRow(inner), links: findRelations({ source: outer }) };
`,
  },
  {
    title: 'Change rows',
    text: 'What they were, and what they are now',
    code: `const ids = query('Document').where('title', 'Console example').ids();
const before = query.ids(ids).pick(['content']);
for (const id of ids) write(id).set('content', 'Changed').delete('icon');
return { before, after: query.ids(ids).pick(['content', 'updatedAt']) };
`,
  },
  {
    title: 'Undo everything',
    text: 'What a transaction wrote is gone when it throws',
    code: `create('Document', { title: 'Console example' });
const held = query('Document').where('title', 'Console example').count();
throw new Error('Within the transaction there were ' + held);
`,
  },
  {
    title: 'A link that may not be',
    text: 'Pages are a tree, so one under the other and back is refused',
    code: `const outer = create('Document', { title: 'Console example' }).id();
const inner = create('Document', { title: 'Console example' }).id();
write(outer).link('has_page', inner);
try {
  write(inner).link('has_page', outer);
} catch (error) {
  return error.message;
}
`,
  },
  {
    title: 'Delete rows',
    text: 'Every page the other examples made, with its links',
    code: `const ids = query('Document').where('title', 'Console example').ids();
for (const id of ids) write(id).destroy();
return { deleted: ids.length };
`,
  },
];
