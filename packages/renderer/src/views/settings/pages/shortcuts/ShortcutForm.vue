<template>
  <SchemaForm
    v-if="found"
    variant="cards"
    :schema="found.form.schema"
    :layout="found.form.layout"
    :defaults="found.form.initial"
    :model-value="found.form.keys"
    :save="([name], keys) => change(name!, keys as Shortcut | null)"
    :reset="([name]) => reset(['shortcuts', name!])"
    :problem-of="([name]) => problemOf(name!)"
    :query="found.words"
  />
  <EmptyState
    v-else
    :icon="SearchX"
    :title="`No commands match “${query.trim()}”`"
    :text="`Try fewer words, or search by keys, such as ${formatShortcut('cmd+k')}.`"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { SearchX } from 'lucide-vue-next';
import { conflictsOf, isInitialShortcut } from '@apackdev/host/fe';
import { untypedUseSettings } from '@apackdev/sdk/fe';
import type { AppSettings } from '@apackdev/sdk/types';
import { formatShortcut, type Shortcut } from '@apackdev/sdk/utils/pure';
import SchemaForm from '@apackdev/ui/components/SchemaForm';
import EmptyState from '@apackdev/ui/design/EmptyState';
import { useShortcutForm } from './shortcut-form';

/** The keys of every command, or of those that a search finds. Each is saved as it is changed */
const props = defineProps<{ query: string }>();

const { commands, find } = useShortcutForm();
const found = computed(() => find(props.query));
const commandOf = (name: string) => commands.value.find(({ key }) => key === name);

const { set, reset } = untypedUseSettings<AppSettings>({ kind: 'app' });

/** Only what is other than a command starts with is stored */
function change(name: string, keys: Shortcut | null) {
  const command = commandOf(name);
  const path = ['shortcuts', name] as const;
  return command && isInitialShortcut(command, keys) ? reset(path) : set({ path, value: keys });
}

function problemOf(name: string): string | undefined {
  const command = commandOf(name);
  const [other] = command ? conflictsOf(commands.value, command) : [];
  return other && `“${other.title}” has the same shortcut, so only one of the two works`;
}
</script>
