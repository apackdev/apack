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

/** The newest rows of a type: the database has them in the order they were made */
const newest = (type: string, limit: number) => `return query.of(${quoted(type)}).orderBy('createdAt', 'desc').limit(${limit}).all();\n`;

/** Code that shows some of what was chosen */
export function codeFor({ kind, name }: CatalogItem): string {
  switch (kind) {
    case 'type':
      return newest(name, 20);
    case 'field':
      return `return query.allEntities().where(${quoted(name)}, { isPresent: true }).limit(20).all([${quoted(name)}]);\n`;
    case 'relation':
      return `// Rows with ${name} links: how many links each has, and the first rows they lead to
const rows = query.allEntities().hasLink({ relKinds: [${quoted(name)}] }).limit(20);
const links = Map.groupBy(rows.outEdges(${quoted(name)}), (link) => link.sourceId);
return rows.all().map((row) => {
  const to = links.get(row.id) ?? [];
  return { ...row, links: to.length, first: to.slice(0, 5).map((link) => link.targetId) };
});
`;
  }
}

/** What the editor holds before a person wrote anything */
export function firstCode(kind: CodeRequest['kind'], catalog: DataCatalog): string {
  const type = busiest(catalog);
  if (kind === 'query')
    return `// What this code returns is shown below
${newest(type, 10)}
// The parts of a query, in this order:
//   filter          where('label', 'Main')  where('label', { contains: 'Ma' })  where('label', { isNull: true })
//   follow links    out('parent_of')  in('parent_of')  ofType('Document')
//   sort and limit  orderBy('label', 'desc')  offset(20)  limit(20)
//   return          all()  all(['label'])  first()  ids()  count()  exists()  explain()
`;
  return `// Like a query, but it can also write. If the code throws an error, none of its changes are kept
return query.of(${quoted(type)}).orderBy('createdAt', 'desc').first();

// Ways to write:
//   const id = create(${quoted(type)}, { … })
//   update(id, { field: value, cleared: null })
//   link(id, 'parent_of', other)  unlink(id, 'parent_of', other)
//   trash(id)  restore(id)  destroy(id)
`;
}

/** What rows are linked to, by a kind of link the busiest type may have */
function linkExamples({ relations }: DataCatalog): CodeExample[] {
  const [linked] = relations;
  if (linked === undefined) return [];
  const kind = quoted(linked);
  const first = `const [link] = query.allEntities().hasLink({ relKinds: [${kind}] }).limit(1).outEdges(${kind});
if (!link) return 'No row has a ${linked} link yet';`;
  return [
    {
      title: 'Follow links from a row',
      text: `The rows that the first row with a ${linked} link leads to`,
      code: `${first}
return query.ids(link.sourceId).out(${kind}).all();
`,
    },
    {
      title: 'Follow links to a row',
      text: `The rows with a ${linked} link to the same row`,
      code: `${first}
return query.ids(link.targetId).in(${kind}).all();
`,
    },
    {
      title: 'Count the links of rows',
      text: `Rows with ${linked} links, and how many each has`,
      code: `const rows = query.allEntities().hasLink({ relKinds: [${kind}] }).limit(20);
const links = Map.groupBy(rows.outEdges(${kind}), (link) => link.sourceId);
return rows.all().map((row) => ({ ...row, links: links.get(row.id)?.length ?? 0 }));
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
        code: newest(type, 10),
      },
      {
        title: 'Row count by type',
        text: 'The types with the most rows first',
        code: `return catalog().types.toSorted((a, b) => b.count - a.count).map(({ name, count }) => ({ name, count }));\n`,
      },
      ...linkExamples(catalog),
      {
        title: 'Explain a query',
        text: 'The index the database used, and how many rows it scanned and returned',
        code: `return query.of(${quoted(type)}).orderBy('createdAt', 'desc').limit(20).explain();\n`,
      },
    ];
  return catalog.types.some(({ name }) => name === 'Document') ? [...PAGE_EXAMPLES] : [];
}

const PAGE_EXAMPLES: readonly CodeExample[] = [
  {
    title: 'Create and link rows',
    text: 'A page with a subpage',
    code: `const outer = create('Document', { title: 'Console example' });
const inner = create('Document', { title: 'Console example', content: 'A subpage' });
link(outer, 'has_page', inner);
return { outer: get(outer), inner: get(inner), links: query.ids(outer).outEdges('has_page') };
`,
  },
  {
    title: 'Update rows',
    text: 'Returns the rows before and after the change',
    code: `const before = query.of('Document').where('title', 'Console example').all(['content']);
for (const { id } of before) update(id, { content: 'Changed', icon: null });
return { before, after: query.ids(before.map(({ id }) => id)).all(['content', 'updatedAt']) };
`,
  },
  {
    title: 'Roll back a transaction',
    text: 'If the code throws an error, none of its changes are kept',
    code: `create('Document', { title: 'Console example' });
const held = query.of('Document').where('title', 'Console example').count();
throw new Error('Pages before the rollback: ' + held);
`,
  },
  {
    title: "A link that isn't allowed",
    text: "Pages form a tree, so a page can't be under its own subpage",
    code: `const outer = create('Document', { title: 'Console example' });
const inner = create('Document', { title: 'Console example' });
link(outer, 'has_page', inner);
try {
  link(inner, 'has_page', outer);
} catch (error) {
  return error.message;
}
`,
  },
  {
    title: 'Delete rows',
    text: 'Every page the other examples created, with its links',
    code: `const ids = query.of('Document').where('title', 'Console example').ids();
for (const id of ids) destroy(id);
return { deleted: ids.length };
`,
  },
];
