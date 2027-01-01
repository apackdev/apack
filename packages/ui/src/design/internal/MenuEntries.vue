<template>
  <template v-for="(item, index) in items" :key="keys[index]">
    <DropdownMenuSeparator v-if="'separator' in item" class="mx-2 my-1 h-px bg-line" />
    <DropdownMenuLabel v-else-if="'heading' in item" class="break-words px-2 pb-0.5 pt-1.5 text-xs text-fg-subtle">
      {{ item.heading }}
    </DropdownMenuLabel>
    <!-- One of the rows the arrow keys go through, whose field takes the focus for it -->
    <div
      v-else-if="'slot' in item"
      role="presentation"
      data-reka-collection-item
      tabindex="-1"
      class="px-1 py-1 outline-none"
      @focus.self="focusField"
      @keydown.capture="leaveField"
      @keydown="keepInField"
    >
      <slot :name="item.slot" />
    </div>
    <DropdownMenuSub v-else-if="item.items">
      <DropdownMenuSubTrigger v-bind="namesOf(item, index)" :class="rowClass(item)" :disabled="item.disabled">
        <MenuRow :item="item" :description-id="`${id}-${index}`" :has-checks="hasChecks" :has-icons="hasIcons" />
        <ChevronRight :size="14" class="-mr-1 shrink-0 self-center text-fg-subtle" aria-hidden="true" />
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent :class="MENU" :side-offset="6" :align-offset="-5" :collision-padding="8">
          <MenuEntries :items="item.items" @choose="emit('choose', $event)">
            <template v-for="name in Object.keys($slots)" :key="name" #[name]><slot :name="name" /></template>
          </MenuEntries>
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
    <DropdownMenuItem
      v-else
      v-bind="namesOf(item, index)"
      :class="rowClass(item)"
      :role="item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'"
      :aria-checked="item.checked"
      :aria-keyshortcuts="item.shortcut && ariaShortcut(item.shortcut)"
      :disabled="item.disabled"
      @select="choose(item, $event)"
    >
      <MenuRow :item="item" :description-id="`${id}-${index}`" :has-checks="hasChecks" :has-icons="hasIcons" />
      <Kbd v-if="item.shortcut" :shortcut="item.shortcut" class="ml-4" />
    </DropdownMenuItem>
  </template>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from 'reka-ui';
import { ChevronRight } from 'lucide-vue-next';
import { ariaShortcut } from '@apackdev/sdk/utils/pure';
import Kbd from '../Kbd.vue';
import { MENU, type MenuAction, type MenuItem } from './menu-items.ts';
import MenuRow from './MenuRow.vue';

const props = defineProps<{ items: readonly MenuItem[] }>();
const emit = defineEmits<{ choose: [item: MenuAction] }>();

/**
 * What each row is, and which one where several are the same. They come and go while the menu is open, and the one that the keys went to
 * stays that one: by its place, Enter would press whichever has that by then
 */
const keys = computed(() => {
  const times = new Map<string, number>();
  return props.items.map((item) => {
    const [kind] = (['heading', 'slot', 'label', 'separator'] as const).filter((each) => each in item);
    const key = `${kind} ${(item as Record<string, unknown>)[kind]}`;
    times.set(key, (times.get(key) ?? 0) + 1);
    return `${times.get(key)} ${key}`;
  });
});

// Every label starts at one edge, whether or not its own row has a mark or an icon
const hasChecks = computed(() => props.items.some((item) => 'label' in item && item.checked !== undefined));
const hasIcons = computed(() => props.items.some((item) => 'label' in item && item.icon));

const id = useId();
/** One that says more of itself is called by its label alone, and the rest is read after that */
const namesOf = ({ label, description }: MenuAction, index: number) => ({
  textValue: label,
  ...(description && { 'aria-label': label, 'aria-describedby': `${id}-${index}` }),
});

const rowClass = (item: MenuAction) => [
  'flex cursor-default select-none gap-2 rounded px-2 text-sm outline-none data-[disabled]:opacity-50',
  item.description ? 'items-start py-1' : 'h-7 items-center',
  item.danger ? 'text-danger data-[highlighted]:bg-danger/10' : 'text-fg data-[highlighted]:bg-hover data-[state=open]:bg-hover',
];

function choose(item: MenuAction, event: Event) {
  if (!item.staysOpen) return emit('choose', item);
  event.preventDefault();
  item.run?.();
}

const ROWS = '[data-reka-collection-item]:not([data-disabled])';

function focusField(event: FocusEvent) {
  (event.currentTarget as HTMLElement).querySelector<HTMLElement>('input, textarea, button')?.focus();
}

/** Up, down and Tab leave a row's field for the next row. They are taken ahead of the field, which may let no key out of it */
function leaveField(event: KeyboardEvent) {
  if (event.isComposing || !['ArrowDown', 'ArrowUp', 'Tab'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  const step = event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey) ? -1 : 1;
  const row = event.currentTarget as HTMLElement;
  const rows = Array.from(row.closest('[role="menu"]')?.querySelectorAll<HTMLElement>(ROWS) ?? []);
  rows.at((rows.indexOf(row) + step) % rows.length)?.focus();
}

/** What edits text would press a row of the menu, or go to one */
function keepInField(event: KeyboardEvent) {
  if (['ArrowLeft', 'ArrowRight', 'Home', 'End', ' '].includes(event.key)) event.stopPropagation();
}
</script>
