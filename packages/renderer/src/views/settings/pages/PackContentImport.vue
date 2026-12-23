<template>
  <TransferPanel
    kind="import"
    label="Import pack content"
    help="Actions, prompts, flows, documents, commands, notes and settings, from the directory a pack’s content was built into."
    :look="look"
    :action="`Import ${formatCount(count, 'item')}`"
    :action-disabled="count === 0"
    :run="bringIn"
  >
    <template #choose="{ found }">
      <p v-if="found.unavailable.length" class="text-xs text-warning">
        Can’t be imported: {{ found.unavailable.map(inWords).join(', ') }}. The pack “{{ found.packId }}” brings nothing that would.
      </p>
      <p v-if="Object.keys(found.content).length === 0" class="text-sm text-fg-muted">There is nothing to import in it.</p>
      <ul v-else class="divide-y divide-line rounded-md border border-line">
        <li v-for="(items, key) in found.content" :key="key">
          <div class="flex items-start gap-1 px-2 py-1.5">
            <IconButton
              size="sm"
              :icon="opened.includes(key) ? ChevronDown : ChevronRight"
              :label="`${inWords(key)}, one by one`"
              :aria-expanded="opened.includes(key)"
              :disabled="items.length === 0"
              @click="opened = toggled(opened, key)"
            />
            <Checkbox
              class="mt-0.5 flex-1"
              :label="inWords(key)"
              :hint="HINTS[key]"
              :model-value="items.length > 0 && chosen[key].length === items.length"
              :indeterminate="chosen[key].length > 0 && chosen[key].length < items.length"
              :disabled="items.length === 0"
              @update:model-value="(isChosen) => (chosen[key] = isChosen ? items.map((item) => item.key) : [])"
            />
            <span class="mt-0.5 shrink-0 text-xs text-fg-subtle">
              {{ items.length ? `${chosen[key].length} of ${items.length}` : 'None' }}
            </span>
          </div>
          <ul v-if="opened.includes(key)" class="flex flex-col gap-1.5 pb-3 pl-8 pr-3">
            <li v-for="item in items" :key="item.key">
              <Checkbox
                :label="item.childCount ? `${item.key} (${item.childCount} in it)` : item.key"
                :hint="item.description"
                :model-value="chosen[key].includes(item.key)"
                @update:model-value="chosen[key] = toggled(chosen[key], item.key)"
              />
            </li>
          </ul>
        </li>
      </ul>
      <Segmented v-model="mode" label="What is there already" :options="MODES" :hint="MODES.find(({ value }) => value === mode)!.hint" />
      <Checkbox v-model="restartsBrain" label="Restart the brain afterwards" />
    </template>
  </TransferPanel>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown, ChevronRight } from 'lucide-vue-next';
import type { PackContentPreview } from '@apackdev/sdk/content';
import { inWords } from '@apackdev/sdk/utils/pure';
import TransferPanel, { type TransferResult } from '@apackdev/ui/components/TransferPanel';
import Checkbox from '@apackdev/ui/design/Checkbox';
import IconButton from '@apackdev/ui/design/IconButton';
import Segmented from '@apackdev/ui/design/Segmented';
import { formatCount } from '@apackdev/ui/format';
import { askPacks } from '@/transport/packs';

const MODES = [
  { value: 'keep-existing', label: 'Keep', hint: 'What is there already stays as it is.' },
  { value: 'replace-on-collision', label: 'Replace', hint: 'What is there already becomes what is imported.' },
  { value: 'wipe-and-replace', label: 'Delete all first', hint: 'Everything of the chosen kinds is deleted before the import.' },
] as const;

const HINTS: Record<string, string | undefined> = {
  flows: 'A flow is left out when an action or a prompt it uses is neither chosen here nor in the app.',
};

/** What is chosen of each kind of content, by its key */
const chosen = ref<Record<string, string[]>>({});
const opened = ref<string[]>([]);
const mode = ref<(typeof MODES)[number]['value']>('replace-on-collision');
const restartsBrain = ref(false);
const count = computed(() => Object.values(chosen.value).reduce((sum, keys) => sum + keys.length, 0));

const toggled = (keys: string[], key: string) => (keys.includes(key) ? keys.filter((each) => each !== key) : [...keys, key]);

async function look(directory: string): Promise<PackContentPreview> {
  const found = await askPacks('previewContent', { directory });
  chosen.value = Object.fromEntries(Object.entries(found.content).map(([key, items]) => [key, items.map((item) => item.key)]));
  opened.value = [];
  return found;
}

async function bringIn({ path: directory, found }: { path: string; found: PackContentPreview }): Promise<TransferResult> {
  const include = Object.entries(found.content).map(([key, items]) => {
    const keys = chosen.value[key];
    return [key, items.length > 0 && keys.length === items.length ? null : [...keys]] as const;
  });
  const { result, errors } = await askPacks('importContent', {
    directory,
    include: Object.fromEntries(include),
    mode: mode.value,
    restartBrain: restartsBrain.value,
  });
  return {
    done: errors.length ? 'Imported, but for what is listed here' : 'Imported',
    // It says how each kind there is went, those that nothing was chosen of too
    details: Object.entries(result)
      .filter(([, { created, updated, skipped }]) => created + updated + skipped > 0)
      .map(([key, { created, updated, skipped }]) => `${inWords(key)}: ${created} added, ${updated} replaced, ${skipped} skipped`),
    problems: errors,
  };
}
</script>
