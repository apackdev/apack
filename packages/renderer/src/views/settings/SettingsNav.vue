<template>
  <nav aria-label="Settings" class="flex w-48 shrink-0 flex-col border-r border-line bg-base @3xl:w-60">
    <div class="p-2">
      <SearchBox :model-value="query" label="Search settings" @update:model-value="(text) => emit('search', text)" />
    </div>
    <div ref="list" class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-3 pt-1" data-testid="settings-pages">
      <div v-for="(group, index) in groups" :key="group.title" role="group" :aria-labelledby="`${id}-${index}`">
        <p :id="`${id}-${index}`" class="px-2 pb-1 text-2xs font-semibold uppercase tracking-wide text-fg-subtle">{{ group.title }}</p>
        <div v-for="page in group.pages" :key="page.id" class="group relative">
          <RowButton
            :class="page.surface && 'pr-8'"
            :icon="page.icon"
            :current="page.id === selected"
            @click="emit('open', page.id)"
            @keydown="walk"
          >
            {{ page.title }}
            <span v-if="page.detail" class="block truncate text-xs text-fg-subtle">{{ page.detail }}</span>
          </RowButton>
          <!-- Over the end of the row, which is marked to its end whether this is there or not -->
          <span v-if="page.surface" class="absolute inset-y-0 right-0.5 flex items-center">
            <IconButton
              size="sm"
              :icon="isShown(page.surface) ? Eye : EyeOff"
              :label="isShown(page.surface) ? `Hide ${page.title} from the toolbar` : `Show ${page.title} in the toolbar`"
              :class="isShown(page.surface) && 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100'"
              @click="setSurfaceVisible(page.surface, !isShown(page.surface))"
              @keydown="walk"
            />
          </span>
        </div>
      </div>
    </div>
  </nav>
</template>

<script setup lang="ts">
import { onMounted, useId, useTemplateRef, watch } from 'vue';
import { Eye, EyeOff } from 'lucide-vue-next';
import { useShell } from '@apackdev/sdk/fe';
import IconButton from '@apackdev/ui/design/IconButton';
import RowButton from '@apackdev/ui/design/RowButton';
import SearchBox from '@apackdev/ui/design/SearchBox';
import type { SettingsPageGroup } from './page-list';

/** The pages of Settings, over which a search looks through all of them */
const props = defineProps<{ groups: readonly SettingsPageGroup[]; selected?: string; query: string }>();
const emit = defineEmits<{ open: [page: string]; search: [query: string] }>();

const id = useId();
const { surfaceVisibility, setSurfaceVisible } = useShell();
const isShown = (surface: string) => surfaceVisibility.value[surface] !== false;

const list = useTemplateRef<HTMLElement>('list');

/** The arrows go from page to page, over what stands beside one */
function walk(event: KeyboardEvent) {
  const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (!by) return;
  const row = (event.currentTarget as HTMLElement).closest('.group')!.querySelector('button')!;
  const rows = [...list.value!.querySelectorAll('button')].filter((button) => button.parentElement!.matches('.group'));
  event.preventDefault();
  rows[rows.indexOf(row) + by]?.focus();
}

// A page can be opened from anywhere in the app
const showSelected = () => list.value?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
onMounted(showSelected);
watch(() => props.selected, showSelected, { flush: 'post' });
</script>
