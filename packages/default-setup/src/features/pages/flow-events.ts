// What happens to pages that a flow can start on. `changes.ts` tells of them.
import { id, object, text } from '@apackdev/sdk/define';

const page = { pageId: id('Document'), title: text({ label: 'Title' }) };

export const flowEvents = {
  'page.created': object(page, {
    label: 'A page was created',
    help: 'By you or by a script. A page you just created has no title or text yet.',
  }),
  'page.changed': object(page, { label: 'You edited a page', help: 'Half a minute after your last change.' }),
  'page.tagged': object(
    { ...page, tag: text({ label: 'Tag' }) },
    { label: 'A page was tagged', help: 'By you or by a script. Once for each tag.' },
  ),
};
