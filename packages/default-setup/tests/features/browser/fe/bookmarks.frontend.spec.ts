import { afterEach, expect, it, vi } from 'vitest';
import BrowserBookmarkDropdown from '#features/browser/fe/components/BrowserBookmarkDropdown.vue';
import { button, mount, press, unmountAll } from '../../../_support/page.ts';

afterEach(unmountAll);

const bookmarks = [
  { url: 'https://one.example', title: 'One' },
  { url: 'https://two.example', title: 'Two' },
];

it('a bookmark opens and is removed from the keyboard as with the mouse', async () => {
  const navigate = vi.fn();
  const remove = vi.fn();
  await mount(BrowserBookmarkDropdown, { bookmarks, onNavigate: navigate, onRemove: remove });

  button('Twohttps://two.example').focus();
  await press('Enter');
  expect(navigate.mock.calls).toEqual([['https://two.example']]);

  button('Remove bookmark One').focus();
  await press(' ');
  expect(remove.mock.calls).toEqual([['https://one.example']]);
  expect(navigate).toHaveBeenCalledOnce();
});

it('Escape closes the list', async () => {
  const close = vi.fn();
  await mount(BrowserBookmarkDropdown, { bookmarks, onClose: close });

  await press('Escape');

  expect(close).toHaveBeenCalledOnce();
});
