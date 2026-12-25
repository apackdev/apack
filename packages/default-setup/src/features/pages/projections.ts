// What a page's text says of other rows: the pages it links to, kept in step whoever writes the text.
import { query, write } from '#generated/ears.ts';
import type { PageId } from './entities.ts';
import { linksIn } from './links.ts';

export const projections = {
  links: {
    from: ['Document'],
    apply(ids: readonly string[]) {
      for (const { id, content, links } of query.withTrashed.ids(ids as readonly PageId[]).pick(['content', 'links'])) {
        const linked = linksIn(content).filter((other) => other !== id);
        if (linked.join() !== links.join()) write(id, { touch: false }).set('links', linked);
      }
    },
  },
};
