<template>
  <div class="flex h-full flex-col bg-base">
    <BrowserTabs
      v-if="data.window && data.tabs"
      :window="data.window"
      :tabs="data.tabs"
      :groups="data.groups"
      :active="data.active"
      :pages="data.pages"
      @select="send({ type: 'SELECT', id: $event })"
      @open="send({ type: 'OPEN', ...$event })"
    />

    <div class="grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1.5 border-b border-line px-2 py-1.5">
      <div class="flex items-center gap-0.5">
        <IconButton :icon="ArrowLeft" label="Back" :disabled="!page.canGoBack" @click="control('back')" />
        <IconButton :icon="ArrowRight" label="Forward" :disabled="!page.canGoForward" @click="control('forward')" />
        <IconButton v-if="page.isLoading" :icon="X" label="Stop" @click="control('stop')" />
        <IconButton v-else :icon="RotateCw" label="Reload" :shortcut="shortcuts.reload" :disabled="!address" @click="control('reload')" />
      </div>
      <!-- One for each tab, so that what was typed for a page isn't carried over to another -->
      <AddressField
        ref="field"
        :key="data.active"
        :address="address"
        :suggestions="suggestions.data ?? []"
        @type="suggestSoon"
        @go="go($event, true)"
        @open="send({ type: 'OPEN', url: $event })"
        @leave="giveKeyboardBack"
      />
      <div class="flex items-center gap-0.5">
        <IconButton
          :icon="Star"
          :label="isBookmarked ? 'Remove bookmark' : 'Bookmark this page'"
          :shortcut="shortcuts.bookmark"
          :pressed="isBookmarked"
          :disabled="!isLasting(address)"
          @click="toggleBookmark"
        />
        <BookmarksButton :bookmarks="bookmarks.data ?? []" @go="go($event)" @remove="removeBookmark" />
        <DownloadsButton
          v-if="data.downloads?.length"
          :downloads="data.downloads"
          @show="showInFolder"
          @remove="browser?.removeDownload($event)"
        />
        <Menu :items="menu" align="end"><IconButton :icon="Ellipsis" label="More actions" /></Menu>
      </div>
    </div>

    <BookmarksBar
      v-if="bookmarks.data?.length && data.settings.showBookmarksBar !== false"
      :bookmarks="bookmarks.data"
      @go="go($event)"
      @open="send({ type: 'OPEN', url: $event })"
      @remove="removeBookmark"
    />
    <FindBar
      v-if="isFinding"
      ref="findBar"
      label="Find in page"
      class="shrink-0 border-b border-line px-2 py-1"
      :model-value="words"
      :of="page.found?.of"
      :at="page.found?.at"
      @update:model-value="find"
      @step="(to) => find(words, to)"
      @close="stopFinding"
    />

    <!-- The page is drawn over this by the main process, while there is one -->
    <div ref="area" class="flex min-h-0 flex-1 flex-col justify-center bg-surface">
      <EmptyState v-if="page.problem" :icon="CircleAlert" title="This page can't be shown" :text="whyNotShown">
        <Button :icon="RotateCw" @click="control('reload')">Try again</Button>
      </EmptyState>
      <EmptyState v-else-if="data.tabs?.length === 0" :icon="Globe" title="No open tabs">
        <Button :icon="Plus" @click="send({ type: 'OPEN' })">New tab</Button>
      </EmptyState>
      <EmptyState v-else-if="data.active && !address" :icon="Globe" title="New tab" text="Search or enter an address." />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import {
  ArrowLeft,
  ArrowRight,
  CircleAlert,
  CodeXml,
  Ellipsis,
  Eraser,
  ExternalLink,
  Globe,
  Plus,
  RotateCw,
  Search,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-vue-next';
import { confirm, isAnyMenuOpen, noticesCorner, notify, type BrowserKey, type BrowserPage, type BrowserPageAction } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { useDebounce } from '@apackdev/ui/composables/useDebounce';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import FindBar from '@apackdev/ui/design/FindBar';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import { ask } from '#generated/events.ts';
import { useFeature, useState } from '#generated/fe.ts';
import { isLasting } from '../address.ts';
import type { ScreenTask } from '../tasks.ts';
import AddressField from './components/AddressField.vue';
import BookmarksBar from './components/BookmarksBar.vue';
import BookmarksButton from './components/BookmarksButton.vue';
import BrowserTabs from './components/BrowserTabs.vue';
import DownloadsButton from './components/DownloadsButton.vue';
import { tabName } from './tabs.ts';
import { zoomBeside } from './zoom.ts';

const { state, send } = useState('browser');
const data = computed(() => state.value.data);
const { view, shortcuts } = useFeature('browser');
const browser = window.electronAPI?.browser;

const tab = computed(() => data.value.tabs?.find(({ id }) => id === data.value.active));
/** What the page that is up says, which is nothing before there is one */
const page = computed((): Partial<BrowserPage> => (tab.value && data.value.pages[tab.value.id]) ?? {});
/** Where it is, or is on its way to */
const address = computed(() => {
  const { going } = data.value;
  return (going && going.tab === tab.value?.id ? going.url : page.value.url) || (tab.value?.url ?? '');
});

/** What Chromium's names for the commoner reasons mean, for whoever doesn't know them */
const REASONS: Readonly<Record<string, string>> = {
  ERR_INTERNET_DISCONNECTED: "You're not connected to the internet",
  ERR_NETWORK_CHANGED: 'Your network changed while the page was loading',
  ERR_PROXY_CONNECTION_FAILED: "The proxy server couldn't be reached",
  ERR_NAME_NOT_RESOLVED: 'No site was found at this address',
  ERR_ADDRESS_UNREACHABLE: "This address can't be reached",
  ERR_CONNECTION_REFUSED: 'The server refused the connection',
  ERR_CONNECTION_RESET: 'The connection was closed before the page arrived',
  ERR_CONNECTION_CLOSED: 'The connection was closed before the page arrived',
  ERR_EMPTY_RESPONSE: "The server didn't send anything",
  ERR_CONNECTION_TIMED_OUT: 'The server took too long to respond',
  ERR_TIMED_OUT: 'The server took too long to respond',
  ERR_TOO_MANY_REDIRECTS: 'The site redirected too many times',
  ERR_SSL_PROTOCOL_ERROR: "The server couldn't set up a secure connection",
  ERR_CERT_AUTHORITY_INVALID: "This computer doesn't trust the site's certificate",
  ERR_CERT_DATE_INVALID: "The site's certificate has expired or isn't valid yet",
  ERR_CERT_COMMON_NAME_INVALID: "The site's certificate is for another address",
};
const whyNotShown = computed(() => {
  const problem = page.value.problem ?? undefined;
  const reason = problem && REASONS[problem];
  return reason ? `${reason} (${problem}).` : problem;
});

const go = (url: string, isTyped = false) => send({ type: 'GO', url, isTyped });
function control(action: BrowserPageAction) {
  if (tab.value) browser?.control(tab.value.id, action);
}

// --- The address -----------------------------------------------------------------------------------------------------

const typed = ref('');
const { debounced: suggestSoon } = useDebounce((text: string) => (typed.value = text), 100);
const suggestions = view.suggestions(() => (typed.value ? { typed: typed.value, now: Date.now() } : undefined), {
  keepPrevious: true,
});

const field = useTemplateRef('field');
/** The keyboard is the page's until the window has it back, which no field here could take from it */
function typeAddress() {
  browser?.focus(null);
  field.value?.focus();
}
const giveKeyboardBack = () => tab.value && browser?.focus(tab.value.id);

// A tab with no page is for an address to be typed in
watch(
  () => (tab.value && !address.value ? tab.value.id : undefined),
  (isEmpty) => isEmpty && typeAddress(),
  { flush: 'post' },
);

// --- Bookmarks -------------------------------------------------------------------------------------------------------

const bookmarks = view.bookmarks();
const isBookmarked = computed(() => bookmarks.data?.some(({ url }) => url === address.value) ?? false);
function removeBookmark(url: string) {
  void ask('browser', 'removeBookmark', { url });
}
function toggleBookmark() {
  if (isBookmarked.value) removeBookmark(address.value);
  else if (tab.value && isLasting(address.value)) {
    void ask('browser', 'bookmark', { url: address.value, title: tabName(tab.value), icon: tab.value.icon });
  }
}

// --- Words in the page -----------------------------------------------------------------------------------------------

const isFinding = ref(false);
const words = ref('');
const findBar = useTemplateRef('findBar');
watch(findBar, (bar) => bar?.focus());
function startFinding() {
  if (!address.value) return;
  browser?.focus(null);
  isFinding.value = true;
  findBar.value?.focus();
}
/** From the start of the page, or a step on from the place that is marked. '' for nothing any more */
function find(text: string, step?: 'next' | 'previous') {
  words.value = text;
  if (tab.value) browser?.find(tab.value.id, text, step);
}
function stopFinding() {
  isFinding.value = false;
  find('');
  giveKeyboardBack();
}
watch(
  () => data.value.active,
  (_now, before) => {
    if (isFinding.value && before) browser?.find(before, '');
    isFinding.value = false;
    words.value = '';
  },
);

// --- What is seldom needed ------------------------------------------------------------------------------------------

const zoom = computed(() => page.value.zoom ?? 1);
function setZoom(to: number) {
  if (tab.value) browser?.setZoom(tab.value.id, to);
}

const showInFolder = (path: string) => window.electronAPI?.shell.showItemInFolder(path);
function openOutside() {
  if (isLasting(address.value)) void window.electronAPI?.shell.openExternal(address.value);
}

function menu(): MenuItem[] {
  const hasPage = address.value !== '';
  return [
    { label: 'Find in page', icon: Search, shortcut: shortcuts.find, disabled: !hasPage, run: startFinding },
    { separator: true },
    { label: 'Zoom in', icon: ZoomIn, shortcut: 'cmd+=', disabled: !hasPage, run: zoomKeys['='] },
    { label: 'Zoom out', icon: ZoomOut, shortcut: 'cmd+-', disabled: !hasPage, run: zoomKeys['-'] },
    { label: `Actual size (now ${Math.round(zoom.value * 100)}%)`, shortcut: 'cmd+0', disabled: zoom.value === 1, run: zoomKeys['0'] },
    { separator: true },
    { label: 'Open in default browser', icon: ExternalLink, disabled: !isLasting(address.value), run: openOutside },
    { label: 'Developer tools', icon: CodeXml, disabled: !hasPage, run: () => control('devtools') },
    { separator: true },
    { label: 'Clear browsing data…', icon: Eraser, danger: true, run: () => void clearData() },
  ];
}

async function clearData() {
  const isSure = await confirm({
    title: 'Clear browsing data?',
    text: 'This signs you out of every site and clears your browsing history. Your tabs and bookmarks are kept.',
    action: 'Clear',
    danger: true,
  });
  if (!isSure) return;
  try {
    await browser?.clearData();
    const forgotten = await ask('browser', 'forgetVisits');
    if (!forgotten.ok) throw new Error(forgotten.failure.message);
    notify({ kind: 'success', title: 'Browsing data cleared' });
  } catch (error) {
    notify({ kind: 'error', title: "Couldn't clear browsing data", text: errorMessage(error) });
  }
}

// --- What the palette and its keys ask of this screen -----------------------------------------------------------------

const tasks: Record<ScreenTask, () => void> = {
  'close': () => void (tab.value && ask('browser', 'close', { ids: [tab.value.id] })),
  'address': typeAddress,
  'find': startFinding,
  'reload': () => control('reload'),
  'bookmark': toggleBookmark,
  'open-outside': openOutside,
  'developer-tools': () => control('devtools'),
  'clear-data': () => void clearData(),
};
// Not before it is drawn, when each has what it acts on
onMounted(() =>
  watch(
    () => data.value.task,
    (task) => {
      if (!task) return;
      send({ type: 'TASK.TAKEN' });
      tasks[task]();
    },
    { immediate: true, flush: 'post' },
  ),
);

/** Pressed over a page. While the keyboard is the window's, these size the app itself */
const zoomKeys: Record<BrowserKey, () => void> = {
  '=': () => setZoom(zoomBeside(zoom.value, 'in')),
  '+': () => setZoom(zoomBeside(zoom.value, 'in')),
  '-': () => setZoom(zoomBeside(zoom.value, 'out')),
  '0': () => setZoom(1),
};

// --- Where the page is drawn -----------------------------------------------------------------------------------------

const area = useTemplateRef('area');
// It lies over the window, so it goes while something is opened there
const isDrawn = computed(() => address.value !== '' && !isAnyMenuOpen.value);
function place() {
  if (!area.value) return;
  const { x, y, width, height } = area.value.getBoundingClientRect();
  // The window's notices would be under it, so it ends above them
  const notices = noticesCorner.value;
  const room = notices && x + width > innerWidth - notices.width ? innerHeight - notices.height - y : height;
  const shown = Math.max(0, Math.min(height, room));
  const size = window.electronAPI?.zoom.getZoomFactor() ?? 1;
  const scaled = (length: number) => Math.round(length * size);
  browser?.setPlace(isDrawn.value ? { x: scaled(x), y: scaled(y), width: scaled(width), height: scaled(shown) } : null);
}
watch([isDrawn, noticesCorner], place);
const sizes = new ResizeObserver(place);

let stopHearing: (() => void) | undefined;
onMounted(() => {
  if (area.value) sizes.observe(area.value);
  stopHearing = browser?.onKey((key) => zoomKeys[key]());
  if (tab.value && !address.value) typeAddress();
});
onBeforeUnmount(() => {
  sizes.disconnect();
  stopHearing?.();
  browser?.setPlace(null);
});
</script>
