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
      return `// Rows with ${name} links: how many links each has, and the first rows they lead to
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
    return `// What this code returns is shown below
return query(${type}).reverse().limit(10).pickAll();

// The parts of a query, in this order:
//   filter          has('label')  lacks('label')  where('label', 'Main')
//   follow links    out('contains')  in('contains')  ofType('Message')
//   sort and limit  orderBy('label', 'desc')  reverse()  distinct()  limit(20)
//   return          pickAll()  pick(['label'])  pickOne()  ids()  first()  count()  exists()  explain()
`;
  return `// Like a query, but it can also write. If the code throws an error, none of its changes are kept
const id = query(${type}).reverse().first();
return id && getRow(id);

// Ways to write:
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
if (!link) return 'No row has a ${linked.kind} link yet';`;
  return [
    {
      title: 'Follow links from a row',
      text: `The rows that the first row with a ${linked.kind} link leads to`,
      code: `${first}
return query.ids(link.source).out(${kind}).pickAll();
`,
    },
    {
      title: 'Follow links to a row',
      text: `The rows with a ${linked.kind} link to the same row`,
      code: `${first}
return query.ids(link.target).in(${kind}).pickAll();
`,
    },
    {
      title: 'Count the links of rows',
      text: `Rows with ${linked.kind} links, and how many each has`,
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
        title: 'Newest rows',
        text: `The 10 newest ${type} rows, with all their fields`,
        code: codeFor({ kind: 'type', name: type }).replace('limit(20)', 'limit(10)'),
      },
      {
        title: 'Row count by type',
        text: 'The types with the most rows first',
        code: `return catalog().types.toSorted((a, b) => b.count - a.count).map(({ name, count }) => ({ name, count }));\n`,
      },
      ...linkExamples(catalog),
      {
        title: 'Explain a query',
        text: 'The index each step used, and how many rows it scanned and kept',
        code: `return query(${quoted(type)}).orderBy('createdAt', 'desc').limit(20).explain();\n`,
      },
    ];
  return [...catalog.roles.slice(0, 1).map(roleExample), ...(catalog.types.some(({ name }) => name === 'Document') ? PAGE_EXAMPLES : [])];
}

const roleExample = (role: string): CodeExample => ({
  title: 'Give a role to a single row',
  text: `The row with the role ${role} keeps it. Set next to another row to move the role there`,
  code: `const holders = query.all().withRole(${quoted(role)}).ids();
const next = holders[0];
if (!next) return 'No row has this role yet';
write(next).grantExclusive(${quoted(role)}, holders);
return { before: holders, now: query.all().withRole(${quoted(role)}).ids() };
`,
});

const PAGE_EXAMPLES: readonly CodeExample[] = [
  {
    title: 'Create and link rows',
    text: 'A page with a subpage',
    code: `const outer = create('Document', { title: 'Console example' }).id();
const inner = create('Document', { title: 'Console example', content: 'A subpage' }).id();
write(outer).link('has_page', inner);
return { outer: getRow(outer), inner: getRow(inner), links: findRelations({ source: outer }) };
`,
  },
  {
    title: 'Update rows',
    text: 'Returns the rows before and after the change',
    code: `const ids = query('Document').where('title', 'Console example').ids();
const before = query.ids(ids).pick(['content']);
for (const id of ids) write(id).set('content', 'Changed').delete('icon');
return { before, after: query.ids(ids).pick(['content', 'updatedAt']) };
`,
  },
  {
    title: 'Roll back a transaction',
    text: 'If the code throws an error, none of its changes are kept',
    code: `create('Document', { title: 'Console example' });
const held = query('Document').where('title', 'Console example').count();
throw new Error('Pages before the rollback: ' + held);
`,
  },
  {
    title: "A link that isn't allowed",
    text: "Pages form a tree, so a page can't be under its own subpage",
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
    text: 'Every page the other examples created, with its links',
    code: `const ids = query('Document').where('title', 'Console example').ids();
for (const id of ids) write(id).destroy();
return { deleted: ids.length };
`,
  },
];
