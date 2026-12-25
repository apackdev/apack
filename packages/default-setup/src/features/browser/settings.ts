import { bool } from '@apackdev/sdk/define';

export const settings = {
  openLinksInApp: bool({
    label: 'Open links in the built-in browser',
    help: 'When off, links open in your default browser.',
    default: true,
  }),
  showBookmarksBar: bool({
    label: 'Show bookmarks bar',
    help: 'Appears below the address bar once you have a bookmark.',
    default: true,
  }),
};
