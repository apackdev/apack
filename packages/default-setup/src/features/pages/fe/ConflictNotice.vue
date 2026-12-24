<template>
  <div v-if="text.theirs !== undefined" role="alert" class="flex flex-wrap items-center gap-2 bg-warning/10 px-4 py-2 text-sm text-fg">
    <TriangleAlert :size="14" class="shrink-0 text-warning" aria-hidden="true" />
    <p class="min-w-0 flex-1">{{ message }} Your changes aren't saved until you choose a version.</p>
    <Button size="sm" @click="isComparing = true">Compare</Button>
    <Button size="sm" @click="take">Use saved version</Button>
    <Button size="sm" variant="solid" tone="accent" @click="keep">Keep mine</Button>

    <Dialog
      v-model:open="isComparing"
      title="Choose a version"
      description="Lines marked − are in the saved version. Lines marked + are your changes."
      size="lg"
    >
      <DiffEditor class="h-[60vh] rounded border border-line" :original="text.theirs" :modified="text.text" readonly label="Differences" />
      <template #footer>
        <Button @click="take">Use saved version</Button>
        <Button variant="solid" tone="accent" @click="keep">Keep mine</Button>
      </template>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { TriangleAlert } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import Dialog from '@apackdev/ui/design/Dialog';
import DiffEditor from '@apackdev/ui/design/DiffEditor';
import type { SavedText } from './saved-text.ts';

const props = defineProps<{
  text: SavedText;
  /** What happened, in a sentence */
  message: string;
}>();

const isComparing = ref(false);
function keep() {
  isComparing.value = false;
  props.text.save();
}
function take() {
  isComparing.value = false;
  props.text.drop();
}
</script>
