<template>
  <div class="flex flex-col gap-2">
    <LoadState inset :of="inUse" what="the tags" />
    <ul v-if="inUse.data" class="flex flex-col gap-1">
      <li v-for="{ name, color, count } in tags" :key="name" class="flex items-center gap-2">
        <ColorPicker :model-value="color ?? null" :label="`Color of ${name}`" allow-clear @update:model-value="paint(name, $event)" />
        <TextField
          :model-value="typed?.name === name ? typed.text : name"
          :label="`Name of ${name}`"
          hide-label
          class="min-w-0 flex-1"
          @update:model-value="typed = { name, text: $event }"
          @change="rename"
          @keydown.esc="typed = undefined"
        >
          <template v-if="count > 0" #after>
            <span class="shrink-0 pr-2 text-xs text-fg-subtle">{{ formatCount(count, 'page') }}</span>
          </template>
        </TextField>
        <IconButton :icon="X" :label="`Remove ${name}${count > 0 ? '…' : ''}`" @click="remove(name, count)" />
      </li>
    </ul>
    <form class="flex items-center gap-2" @submit.prevent="add">
      <TextField v-model="added" label="New tag" hide-label class="min-w-0 flex-1" placeholder="New tag" />
      <Button type="submit" :icon="Plus" :disabled="!added.trim()">Add</Button>
    </form>
  </div>
</template>

<script setup lang="ts">
// The tags with their colours. It is part of the page and of the settings, so it has nothing the page shares.
import { computed, ref } from 'vue';
import { Plus, X } from 'lucide-vue-next';
import { confirm } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import ColorPicker from '@apackdev/ui/design/ColorPicker';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import TextField from '@apackdev/ui/design/TextField';
import { formatCount } from '@apackdev/ui/format';
import { useFeature } from '#generated/fe.ts';
import { told } from './told.ts';

const { view, run, settings } = useFeature('pages');

/** Which pages have which. Until that is known none is shown: one that pages have is only removed once the person has agreed */
const inUse = view.tags();
/** Those that are offered, in their order, then those only pages have */
const tags = computed(() => {
  const counts = new Map((inUse.data ?? []).map(({ name, count }) => [name, count]));
  const offered = settings.tags.map(({ name, color }) => ({ name, color, count: counts.get(name) ?? 0 }));
  const others = (inUse.data ?? []).filter(({ name }) => !settings.tags.some((tag) => tag.name === name));
  return [...offered, ...others.map((tag) => ({ ...tag, color: undefined }))];
});

const paint = (name: string, color: string | null) => void told(run.keepTag({ name, ...(color && { color }) }));

const added = ref('');
async function add() {
  const name = added.value.trim();
  if (!name || tags.value.some((tag) => tag.name === name)) return void (added.value = '');
  if ((await told(run.keepTag({ name }))).ok) added.value = '';
}

/** A name that is being typed. Pages take it once it is finished */
const typed = ref<{ name: string; text: string }>();
async function rename() {
  const { name, text } = typed.value ?? {};
  const to = text?.trim();
  if (!name || !to || to === name) return void (typed.value = undefined);
  const isJoined = tags.value.some((tag) => tag.name === to);
  const isSure =
    !isJoined
    || (await confirm({
      title: `Merge “${name}” into “${to}”?`,
      text: `A tag named “${to}” already exists. Pages tagged “${name}” get “${to}” instead. This can't be undone.`,
      action: 'Merge',
      danger: true,
    }));
  if (isSure) await told(run.renameTag({ name, to }));
  typed.value = undefined;
}

async function remove(name: string, count: number) {
  const isSure =
    count === 0 || (await confirm({ title: `Remove “${name}” from ${formatCount(count, 'page')}?`, action: 'Remove', danger: true }));
  if (isSure) await told(run.removeTag({ name }));
}
</script>
