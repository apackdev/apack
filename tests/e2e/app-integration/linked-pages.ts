// Pages as a tool writes them, past any command of the app: what a page links to is found out by the app.

/** What every page has beside its title. The app fills these in, and a tool with no app running doesn't */
export const PAGE_FIELDS = "content: '', tags: [], favorite: false, hideCompleted: false, links: []";

/** Makes a page and one whose text links to it, and answers the ids of both in that order */
export const LINKED_PAGES = `
  const target = create(EARS.Entity.Document, { ${PAGE_FIELDS}, title: 'target' }).id();
  const source = create(EARS.Entity.Document, { ${PAGE_FIELDS}, title: 'source', content: '[t](apack-ref://page/' + target + ')' }).id();
  return [target, source];`;

/** The ids of the pages a page is known to link to */
export const linksOf = (id: string) => `return query.ids([${JSON.stringify(id)}]).pickOne(['links']).links`;
