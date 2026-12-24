// What happens to pages that a flow can start on. `changes.ts` tells of them.
import { id, object, text } from '@apackdev/sdk/define';

const page = { pageId: id('Document'), title: text({ label: 'Title' }) };

export const flowEvents = {
  'page.created': object(page, {
    label: 'A page was created',
    help: 'By you, or by a script. One you just made has no title and no text yet.',
  }),
  'page.changed': object(page, { label: 'You changed a page', help: 'And have left it alone for half a minute since.' }),
  'page.tagged': object(
    { ...page, tag: text({ label: 'Tag' }) },
    { label: 'A page was tagged', help: 'By you, or by a script. Once for each tag.' },
  ),
};
