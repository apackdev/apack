// The browser's tabs and address bar from the keyboard, for what a mouse does there with its middle button
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import BrowserNavBar from '#features/browser/fe/components/BrowserNavBar.vue';
import BrowserTabBar from '#features/browser/fe/components/BrowserTabBar.vue';
import { button, focused, input, mount, press, pressMenuKey, unmountAll } from '../../../_support/page.ts';

beforeEach(() => {
  vi.stubGlobal('CSS', { escape: (text: string) => text });
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

it('closes the tab with the focus, which goes to the one beside it, and opens its menu', async () => {
  const props = reactive({
    tabs: ['News', 'Mail', 'Maps'].map((title, id) => ({ id, title, url: '', favicon: '', isLoading: false, isMuted: false })),
    activeTabId: 0,
    tabGroups: [],
    onClose: (id: number) => {
      props.tabs = props.tabs.filter((tab) => tab.id !== id);
    },
  });
  await mount(BrowserTabBar, props);
  button('Mail').focus();

  await press('Delete');
  await nextTick();
  expect([props.tabs.map((tab) => tab.title), focused()]).toEqual([['News', 'Maps'], 'Maps']);

  await pressMenuKey();
  await vi.waitFor(() => expect(focused()).toBe('Duplicate Tab'));
});

it('opens what the address bar says in a tab of its own with Cmd and Enter', async () => {
  const open = vi.fn();
  const navigate = vi.fn();
  await mount(BrowserNavBar, {
    addressBarValue: '',
    canGoBack: false,
    canGoForward: false,
    isLoading: false,
    suggestions: [],
    selectedSuggestionIndex: -1,
    inlineCompletion: '',
    isBookmarked: false,
    bookmarks: [],
    onOpenInNewTab: open,
    onNavigate: navigate,
  });
  input('Address').focus();
  input('Address').value = 'example.com';

  await press('Enter', { metaKey: true });
  await press('Enter', { metaKey: true, repeat: true });
  expect(open).toHaveBeenCalledExactlyOnceWith('example.com');
  expect(navigate).not.toHaveBeenCalled();
});
