<template>
  <div class="flex min-h-0 flex-col">
    <div class="shrink-0 px-2 pb-2">
      <SearchBox v-model="text" label="Search threads and messages" size="sm" :loading="isLooking" />
    </div>
    <slot v-if="!text.trim()" />
    <Banner v-else-if="failure" tone="danger" inset class="mx-2">Couldn't search: {{ failure }}</Banner>
    <EmptyState
      v-else-if="hits?.length === 0"
      :title="`Nothing matches “${text.trim()}”`"
      text="Search by a thread's name or short code, or by words in its messages."
      :icon="SearchX"
    />
    <div v-else class="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
      <RowButton
        v-for="hit in hits"
        :key="hit.id"
        :icon="hit.open.type === 'OPEN_MESSAGE' ? MessageSquare : MessagesSquare"
        @click="emit('open', hit.open)"
      >
        <Highlight class="block truncate text-fg" :text="hit.title" :query="text" :ranges="hit.titleMarks" />
        <Highlight
          v-if="hit.detail"
          class="line-clamp-3 whitespace-normal break-words text-xs text-fg-subtle"
          :text="hit.detail"
          :query="text"
          :ranges="hit.detailMarks"
        />
      </RowButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { MessageSquare, MessagesSquare, SearchX } from 'lucide-vue-next';
import { useSurfaceMemory } from '@apackdev/sdk/fe';
import { useDebounce } from '@apackdev/ui/composables/useDebounce';
import Banner from '@apackdev/ui/design/Banner';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Highlight from '@apackdev/ui/design/Highlight';
import RowButton from '@apackdev/ui/design/RowButton';
import SearchBox from '@apackdev/ui/design/SearchBox';
import type { ThreadHit } from '#features/threads/be/find.ts';
import { ask } from '#generated/events.ts';
import { ref as featureRef } from '#generated/ref.ts';

/** A box that finds threads by name, short code and what was said in them, over what is shown while nothing is searched for */
const emit = defineEmits<{ open: [event: ThreadHit['open']] }>();
defineSlots<{ default(): unknown }>();

/** Kept while the box is away, to go on from */
const text = useSurfaceMemory(featureRef('threads'), 'search', '');
/** What was found last. It stays while more is typed, until there is an answer to that */
const hits = ref<readonly ThreadHit[]>();
const failure = ref<string>();
const isLooking = ref(false);

let asked = '';
async function look() {
  const now = (asked = text.value);
  const outcome = await ask('threads', 'find', { text: now, limit: 30 });
  if (asked !== now) return;
  isLooking.value = false;
  if (outcome.ok) hits.value = outcome.value;
  failure.value = outcome.ok ? undefined : outcome.failure.message;
}
const { debounced, cancel } = useDebounce(() => void look(), 200);

watch(
  text,
  (now) => {
    isLooking.value = now.trim() !== '';
    if (isLooking.value) return debounced();
    cancel();
    asked = '';
    hits.value = undefined;
  },
  { immediate: true },
);
</script>
