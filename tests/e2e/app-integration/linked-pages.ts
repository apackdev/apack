// Pages as a tool writes them, past any command of the app: what a page links to is found out by the app.

/** Makes a page and one whose text links to it, and answers the ids of both in that order */
export const LINKED_PAGES = `
  const target = create(EARS.Entity.Document, { title: 'target' });
  const source = create(EARS.Entity.Document, { title: 'source', content: '[t](apack-ref://page/' + target + ')' });
  return [target, source];`;

/** The ids of the pages a page is known to link to */
export const linksOf = (id: string) => `return query.ids([${JSON.stringify(id)}]).first(['links']).links`;
