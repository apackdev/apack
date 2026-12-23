<template>
  <Popover v-model:open="isOpen" label="Choose an icon" content-class="w-[306px]">
    <template #trigger>
      <button
        v-bind="$attrs"
        type="button"
        :aria-label="label"
        :disabled="disabled"
        class="flex shrink-0 items-center justify-center rounded leading-none transition-colors duration-fast enabled:hover:bg-hover disabled:cursor-not-allowed"
        :class="SIZES[size]"
      >
        <template v-if="modelValue">{{ modelValue }}</template>
        <slot v-else />
      </button>
    </template>

    <template #default="{ close }">
      <div class="shrink-0 p-2">
        <SearchBox ref="search" v-model="typed" label="Search icons" @keydown.down.prevent="focusIcon(0)" />
      </div>
      <!-- The keys go through the icons themselves -->
      <div v-if="!typed" class="grid min-h-[55px] shrink-0 grid-cols-9 border-b border-line px-2 pb-1.5">
        <Tooltip v-for="(group, index) in groups" :key="group.name" :text="group.name" repeats>
          <button
            type="button"
            tabindex="-1"
            :aria-label="group.name"
            :aria-current="index === shown || undefined"
            class="mx-auto flex h-6 w-6 items-center justify-center rounded text-sm hover:bg-hover"
            :class="index === shown && 'bg-selected'"
            @click="scrollTo(index)"
          >
            {{ group.icon }}
          </button>
        </Tooltip>
      </div>

      <!-- eslint-disable-next-line vuejs-accessibility/no-static-element-interactions -- keys of the icons in it, one of which has the focus -->
      <div ref="grid" class="h-56 shrink-0 overflow-y-auto px-2 pb-1.5" @scroll="shown = groupAtTop()" @keydown="onIconKey">
        <section v-for="(group, index) in listed" :key="group.name" :aria-label="group.name">
          <h3 v-if="!typed" class="sticky top-0 bg-overlay px-0.5 py-1 text-xs font-medium text-fg-subtle">{{ group.name }}</h3>
          <div class="grid grid-cols-9" :class="typed ? 'pt-1' : index < listed.length - 1 && 'mb-1'">
            <button
              v-for="emoji in group.emojis"
              :key="emoji"
              type="button"
              tabindex="-1"
              data-icon
              :aria-current="emoji === modelValue || undefined"
              class="flex h-8 w-full items-center justify-center rounded text-lg hover:bg-hover"
              :class="emoji === modelValue && 'bg-selected'"
              @click="(emit('update:modelValue', emoji), close())"
            >
              {{ emoji }}
            </button>
          </div>
        </section>
        <EmptyState v-if="typed && found.length === 0" title="No icon found" />
      </div>

      <div v-if="modelValue" class="shrink-0 border-t border-line p-1">
        <RowButton :icon="X" @click="(emit('update:modelValue', null), close())">Remove the icon</RowButton>
      </div>
    </template>
  </Popover>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { X } from 'lucide-vue-next';
import EmptyState from './EmptyState.vue';
import Popover from './Popover.vue';
import RowButton from './RowButton.vue';
import SearchBox from './SearchBox.vue';
import Tooltip from './Tooltip.vue';

/** A button that shows an icon a person chose among the emojis, and lets them choose another */
defineOptions({ inheritAttrs: false });

const SIZES = { sm: 'h-5 w-5 text-sm', md: 'h-8 w-8 text-xl', lg: 'h-11 w-11 text-[26px]' };
const COLUMNS = 9;

withDefaults(
  defineProps<{
    modelValue?: string | null;
    /** What it is the icon of: `Icon of Groceries` */
    label: string;
    size?: keyof typeof SIZES;
    disabled?: boolean;
  }>(),
  { modelValue: null, size: 'md' },
);

const emit = defineEmits<{ 'update:modelValue': [icon: string | null] }>();

defineSlots<{ /** What the button shows while no icon is chosen */ default?(): unknown }>();

const isOpen = ref(false);
const typed = ref('');
const shown = ref(0);
const search = useTemplateRef('search');
const grid = useTemplateRef('grid');

const table = shallowRef<typeof import('./internal/emojis.ts')>();
watch(isOpen, async (open) => {
  if (!open) return;
  typed.value = '';
  shown.value = 0;
  table.value ??= await import('./internal/emojis.ts');
});

const groups = computed(() => table.value?.EMOJI_GROUPS ?? []);

/** Those that have every word that was typed, first the ones it begins a word of */
const found = computed(() => {
  const parts = typed.value.toLowerCase().split(/\s+/).filter(Boolean);
  const having = (before: string) => (emoji: string) =>
    parts.every((part) => ` ${table.value!.EMOJI_WORDS[emoji]}`.includes(before + part));
  const all = [...new Set(groups.value.flatMap(({ emojis }) => emojis))];
  return [...new Set([...all.filter(having(' ')), ...all.filter(having(''))])];
});

const listed = computed(() => (typed.value ? [{ name: 'Icons found', emojis: found.value }] : groups.value));

const focusIcon = (index: number) => grid.value?.querySelectorAll<HTMLElement>('[data-icon]')[index]?.focus();

/** The icons by the rows they are drawn in. A group begins one of its own, so its last may be a short one */
const rows = computed(() => {
  let count = 0;
  return listed.value.flatMap(({ emojis }) => {
    const first = count;
    count += emojis.length;
    return Array.from({ length: Math.ceil(emojis.length / COLUMNS) }, (_, row) => ({
      start: first + row * COLUMNS,
      length: Math.min(COLUMNS, emojis.length - row * COLUMNS),
    }));
  });
});

/** Where an arrow key leads from an icon, if to another */
function iconBeside(index: number, key: string): number | undefined {
  if (key === 'ArrowLeft') return index > 0 ? index - 1 : undefined;
  if (key === 'ArrowRight') return index + 1;
  const row = rows.value.findLastIndex(({ start }) => start <= index);
  const next = rows.value[row + (key === 'ArrowDown' ? 1 : -1)];
  return next && next.start + Math.min(index - rows.value[row]!.start, next.length - 1);
}

function onIconKey(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key.startsWith('Arrow')) {
    event.preventDefault();
    const icons = [...grid.value!.querySelectorAll('[data-icon]')];
    const next = iconBeside(icons.indexOf(document.activeElement!), event.key);
    if (next !== undefined) focusIcon(next);
    else if (event.key !== 'ArrowDown') search.value?.focus();
  } else if (event.key.length === 1 && event.key !== ' ') search.value?.focus(); // which the letter is then written in
}

const sections = () => [...grid.value!.querySelectorAll('section')];
const topOf = (element: Element) => element.getBoundingClientRect().top;

function scrollTo(index: number) {
  grid.value!.scrollTop += topOf(sections()[index]!) - topOf(grid.value!);
}

const groupAtTop = () =>
  typed.value
    ? 0
    : Math.max(
        0,
        sections().findLastIndex((section) => topOf(section) <= topOf(grid.value!) + 8),
      );

watch(typed, () => grid.value?.scrollTo({ top: 0 }));
</script>
