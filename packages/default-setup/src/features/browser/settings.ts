import { bool } from '@apackdev/sdk/define';

export const settings = {
  openLinksInApp: bool({
    label: 'Open links in the built-in browser',
    help: 'Otherwise they open in your system’s browser.',
    default: true,
  }),
  showBookmarksBar: bool({
    label: 'Show the bookmarks bar',
    help: 'Under the address, once there is a bookmark.',
    default: true,
  }),
};
