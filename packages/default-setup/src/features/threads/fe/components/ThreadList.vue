<template>
  <!-- A press beside the threads lets go of what is selected, as Escape does -->
  <div ref="scroller" class="@container min-h-0 overflow-y-auto" role="presentation" @scroll="askForMore" @click="letGo">
    <LoadState v-if="view" inset :of="view" what="the threads" />
    <Tree
      v-if="!view || view.data !== undefined"
      ref="tree"
      v-model:renaming="renaming"
      :class="hasMore && '!min-h-0'"
      :label="label"
      :nodes="nodes"
      :selection="selected"
      :expanded="expanded"
      :multiple="multiple"
      :renamable="isThread"
      :movable="movable || nests"
      :nests="nests"
      :can-move="canMove"
      :menu="menuOf"
      :query="query"
      :row-height="isTall ? 48 : 30"
      @update:selection="select"
      @update:expanded="emit('update:expanded', $event)"
      @open="({ data }) => data && show(data, opens)"
      @rename="({ data }, name) => data && rename(data, name)"
      @remove="([node]) => takeAway(meant(node))"
      @move="({ nodes: [node], target }) => target?.data && setParent(threadsOf(meant(node)), target.data)"
      @drag="(event, [node]) => emit('drag', event, threadsOf(meant(node)))"
    >
      <template #icon="{ node }">
        <StateDot v-if="node.data" :state="stateOf(node.data.state)" />
        <component :is="node.icon" v-else-if="node.icon" :size="14" class="shrink-0" aria-hidden="true" />
      </template>
      <template #name="{ node }">
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <Highlight :text="node.name" :query="query" class="truncate" :class="!node.data && 'text-xs font-medium'" />
          <ThreadTags v-if="isTall && node.data" :tags="node.data.tags" :known="settings?.tags" />
        </span>
      </template>
      <template #after="{ node }">
        <ThreadRowEnd
          v-if="node.data"
          :thread="node.data"
          :settings="settings"
          :opens="opens"
          :is-tall="isTall"
          @other="show(node.data, opens === 'chat' ? 'details' : 'chat')"
        >
          <IconButton v-if="out" :icon="X" :label="out.label" size="sm" tabindex="-1" @click="out.run(node.data, branchOf(node))" />
        </ThreadRowEnd>
      </template>
      <template #empty><slot name="empty" /></template>
    </Tree>
    <div v-if="hasMore" class="py-1 text-center"><Button variant="ghost" size="sm" @click="emit('more')">Show more</Button></div>
  </div>
</template>

<script lang="ts">
import type { Component } from 'vue';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';

/** Threads under a heading, which opens and closes */
export interface ThreadBranch {
  id: string;
  name: string;
  icon?: Component;
  items: readonly ThreadItem[];
}
export type ThreadItem = ThreadRow | ThreadBranch;
</script>

<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue';
import { X } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import Highlight from '@apackdev/ui/design/Highlight';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState, { type Loading } from '@apackdev/ui/design/LoadState';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import Tree, { type TreeNode, type TreePlace } from '@apackdev/ui/design/Tree';
import { useSettings, useState } from '#generated/fe.ts';
import { nameOf, openDetails, remove, rename, setParent } from '../thread-actions.ts';
import { threadMenu } from '../thread-menu.ts';
import { useThreadStates } from '../thread-states.ts';
import StateDot from './StateDot.vue';
import ThreadRowEnd from './ThreadRowEnd.vue';
import ThreadTags from './ThreadTags.vue';

/** Threads, wherever there are several to see: one row, one menu, one way to rename. It scrolls by itself */
const props = withDefaults(
  defineProps<{
    /** What it lists, for a screen reader: `Recent threads` */
    label: string;
    items: readonly ThreadItem[];
    /** What they are read with. Until that has an answer the list says how it stands, and when it can't have another */
    view?: Loading;
    /** What a press on a thread opens. A button in its row opens the other, and its menu both */
    opens?: 'chat' | 'details';
    /** The ids of what is selected. Left out, the list keeps them itself: the thread that is open in the chat, or what was pressed since */
    selection?: readonly string[];
    /** Several can be selected, and what is done to one of them is done to all */
    multiple?: boolean;
    /** The ids of the headings that are open. Left out, the list keeps them itself */
    expanded?: readonly string[];
    /** A thread can be dragged to another place, which takes it as what `drag` adds to it */
    movable?: boolean;
    /** A thread dragged onto another is put under it */
    nests?: boolean;
    /** Two lines to a row, for where there is no width for columns */
    isTall?: boolean;
    /** What was searched for, marked in the names */
    query?: string;
    /** There are more than these */
    hasMore?: boolean;
    /** What the menu has here beside what it has everywhere */
    menu?: (threads: readonly ThreadRow[]) => readonly MenuItem[];
    /**
     * What takes a thread out of this list alone, where it is in it for a reason of its own, such as a link. Its row and its
     * menu offer it, and it is what the Delete key does here. `branch` is the id of the heading the thread is under
     */
    out?: { label: string; run(thread: ThreadRow, branch: string | undefined): void };
  }>(),
  { view: undefined, opens: 'chat', selection: undefined, expanded: undefined, query: undefined, menu: undefined, out: undefined },
);

const emit = defineEmits<{
  /** A thread's chat is to be opened */
  'chat': [threadId: string];
  'update:selection': [ids: string[]];
  'update:expanded': [ids: string[]];
  /** The end of the list is near */
  'more': [];
  'drag': [event: DragEvent, threads: ThreadRow[]];
}>();

defineSlots<{
  /** In place of the rows when there are none */
  empty?(): unknown;
}>();

type Node = TreeNode<ThreadRow | undefined>;

const { value: settings } = useSettings('threads');
const stateOf = useThreadStates();
const { child } = useState('threads');
const { state: activeChat } = useState(() => child('activeChat'));
const openId = computed(() => activeChat.value?.data.currentThread.id);

const nodes = computed(() => nodesOf(props.items));

/** A thread can stand under more than one heading, so its row is named by both */
const nodesOf = (items: readonly ThreadItem[], within = ''): Node[] =>
  items.map((item) =>
    'items' in item
      ? { id: item.id, name: item.name, icon: item.icon, children: nodesOf(item.items, `${item.id}/`), data: undefined }
      : { id: within + item.id, name: nameOf(item), isCurrent: item.id === openId.value, data: item },
  );
const branchOf = ({ id, data }: Node) => (id === data?.id ? undefined : id.slice(0, id.lastIndexOf('/')));

const everyNode = (given: readonly Node[]): Node[] => given.flatMap((node) => [node, ...everyNode(node.children ?? [])]);
const threadsOf = (given: readonly Node[]) => given.flatMap(({ data }) => data ?? []);
const isThread = ({ data }: Node) => data !== undefined;
const canMove = ([node]: readonly Node[], { target }: TreePlace<ThreadRow | undefined>) =>
  props.nests === true && target?.data !== undefined && meant(node).length > 0;

/** What was selected here, until another thread is opened */
const own = ref<readonly string[]>();
watch(openId, () => (own.value = undefined));
const open = computed(() => everyNode(nodes.value).flatMap(({ id, isCurrent }) => (isCurrent ? id : [])));
const selected = computed(() => props.selection ?? own.value ?? open.value);

function select(ids: string[]) {
  own.value = ids;
  emit('update:selection', ids);
}

const renaming = ref<string | null>(null);

/** The rows that something done to one is done to: all that are selected where it is one of them. A heading is no thread, so it is none */
function meant(node: Node): Node[] {
  const isSelected = ({ id }: Node) => selected.value.includes(id);
  return (isSelected(node) ? everyNode(nodes.value).filter(isSelected) : [node]).filter(isThread);
}

function menuOf(node: Node | undefined): MenuItem[] {
  if (!node?.data) return [];
  const nodesMeant = meant(node);
  const threads = threadsOf(nodesMeant);
  const { out } = props;
  return threadMenu(threads, settings.value, {
    openChat: (threadId) => emit('chat', threadId),
    rename: () => (renaming.value = node.id),
    own: out ? [{ label: out.label, icon: X, run: () => takeAway(nodesMeant) }] : props.menu?.(threads),
    parents: props.nests ? threadsOf(everyNode(nodes.value)) : undefined,
  });
}

/** Takes them out of this list alone where it does that, and deletes them everywhere else */
function takeAway(given: readonly Node[]) {
  const { out } = props;
  if (out) {
    for (const node of given) if (node.data) out.run(node.data, branchOf(node));
  } else if (given.length > 0) void remove(threadsOf(given));
}

function show({ id }: ThreadRow, what: 'chat' | 'details') {
  if (what === 'chat') emit('chat', id);
  else openDetails(id);
}

function letGo({ target }: MouseEvent) {
  if (props.multiple && !(target as Element).closest('[role="treeitem"], button')) select([]);
}

const scroller = useTemplateRef<HTMLElement>('scroller');
const tree = useTemplateRef('tree');

/** Whether the list ends in a thread, and not in a heading that is closed, under which more would be out of sight */
const endsOpen = computed(() => {
  let last = props.items.at(-1);
  while (last && 'items' in last && props.expanded?.includes(last.id)) last = last.items.at(-1);
  return last !== undefined && !('items' in last);
});

/** Asks for more once the end is near, and until there are enough to fill what is seen of it */
function askForMore() {
  const { scrollTop = 0, clientHeight = 0, scrollHeight = 0 } = scroller.value ?? {};
  if (props.hasMore && endsOpen.value && clientHeight > 0 && scrollTop + clientHeight > scrollHeight - 200) emit('more');
}
watch(() => [props.items, props.expanded, props.hasMore], askForMore, { flush: 'post' });
onMounted(askForMore);

defineExpose({
  /** What has the focus while the keys are on a thread */
  element: () => scroller.value?.querySelector<HTMLElement>('[role="tree"]'),
  /** Puts the keys on a thread and scrolls to it */
  reveal: (threadId: string) => tree.value?.reveal(threadId),
  toTop: () => scroller.value?.scrollTo({ top: 0 }),
});
</script>
