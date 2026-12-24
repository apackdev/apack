<template>
  <Dialog
    open
    :title="replaces ? `Replace ${replaces.name}` : 'Install a pack'"
    :description="description"
    :action="replaces ? 'Replace' : 'Install'"
    :busy="isWorking"
    :action-disabled="!source.trim()"
    @update:open="emit('close')"
    @submit="submit"
  >
    <TextField
      v-model="source"
      label="Source"
      placeholder="owner/repo"
      hint="A GitHub repository (owner/repo or owner/repo@tag), the URL of a .tgz or .zip file, or a folder."
      :error="problem?.text"
      autocomplete="off"
      spellcheck="false"
      @update:model-value="problem = undefined"
    >
      <template v-if="selectDirectory" #after>
        <IconButton size="sm" class="mr-0.5" :icon="FolderOpen" label="Choose a folder…" @click="chooseFolder" />
      </template>
    </TextField>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { FolderOpen } from 'lucide-vue-next';
import Dialog from '@apackdev/ui/design/Dialog';
import IconButton from '@apackdev/ui/design/IconButton';
import TextField from '@apackdev/ui/design/TextField';
import { changePack } from '@/runtime/pack-changes';
import { useAttempts } from './attempts.ts';

/** Asks where a pack is, and installs it from there. Closed before that is done, it goes on */
const props = defineProps<{
  /** The pack whose place it takes. Left out, it is one more */
  replaces?: { id: string; name: string };
}>();
const emit = defineEmits<{ close: [] }>();

const description = computed(() =>
  props.replaces
    ? `Your version must have the same ID, “${props.replaces.id}”. It replaces the installed files, and from then on you update the pack yourself. The pack's data and settings are kept.`
    : 'Packs have the same access to your files and accounts as you do. Only install packs from publishers you trust.',
);

const source = ref('');
const isWorking = ref(false);
const { problem, attempt } = useAttempts();

const selectDirectory = window.electronAPI?.fileUtils.selectDirectory;
async function chooseFolder() {
  const directory = await selectDirectory?.();
  if (!directory) return;
  source.value = directory;
  problem.value = undefined;
}

/** A path, by how it begins: anything else is an address or a repository */
const isPath = (text: string) => /^([/~.]|[a-z]:[\\/])/i.test(text);

async function submit() {
  const packSlug = source.value.trim();
  const from = { packSlug, sourceKind: isPath(packSlug) ? 'local' : undefined };
  const { replaces } = props;
  isWorking.value = true;
  const isDone = replaces
    ? await attempt(
        `Couldn't replace ${replaces.name}`,
        () => changePack(replaces.id, 'Replacing', 'replace', { packId: replaces.id, ...from }),
        `${replaces.name} was replaced`,
      )
    : await attempt(`Couldn't install ${packSlug}`, () => changePack(packSlug, 'Installing', 'install', from), `${packSlug} was installed`);
  isWorking.value = false;
  if (isDone) emit('close');
}
</script>
