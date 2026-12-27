// What a page's text says of other rows: the pages it links to, kept in step whoever writes the text.
import { query, update } from '#generated/ears.ts';
import type { PageId } from './entities.ts';
import { linksIn } from './links.ts';

export const projections = {
  links: {
    from: ['Document'],
    apply(ids: readonly string[]) {
      for (const { id, content, links } of query.ids(ids as readonly PageId[], { includeTrashed: true }).all(['content', 'links'])) {
        const linked = linksIn(content).filter((other) => other !== id);
        if (linked.join() !== links.join()) update(id, { links: linked }, { touch: false });
      }
    },
  },
};
