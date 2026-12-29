<template>
  <DialogRoot :open="modelValue" @update:open="emit('update:modelValue', $event)">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-dialog bg-[rgb(var(--shadow)/0.8)]" />
      <DialogContent
        data-dialog
        aria-describedby=""
        class="fixed inset-0 z-dialog m-auto flex h-fit w-fit flex-col items-end gap-2 outline-none"
        @open-auto-focus="focusFirstField"
        @close-auto-focus="giveBack"
      >
        <DialogTitle class="sr-only">Image</DialogTitle>
        <div class="flex gap-px rounded-lg border border-line-strong bg-overlay p-px shadow-popover">
          <CopyButton ref="copyButton" :picture="imageSrc" label="Copy image" size="md" side="bottom" />
          <IconButton
            v-for="action in actions"
            :key="action.label"
            :icon="action.icon"
            :label="action.label"
            side="bottom"
            @click="action.run"
          />
          <IconButton :icon="X" label="Close" side="bottom" autofocus @click="close" />
        </div>
        <ContextMenu :items="[{ label: 'Copy image', icon: Copy, run: () => copyButton?.copy() }, ...actions]" label="Image">
          <!-- On the ground the page has, for one that is drawn on nothing -->
          <img :src="imageSrc" alt="" class="max-h-[85vh] min-h-[120px] min-w-[120px] max-w-[90vw] rounded-lg bg-surface object-contain" />
        </ContextMenu>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui';
import { Copy, Download, ExternalLink, X } from 'lucide-vue-next';
import { notify, openLink, useTrackedMenuOpen } from '@apackdev/sdk/fe';
import { webUrlProblem } from '@apackdev/sdk/utils/pure';
import { downloadPicture } from '../utils/internal/picture.ts';
import { focusFirstField } from './internal/first-field.ts';
import { useFocusBack } from './internal/use-focus-back.ts';
import ContextMenu from './ContextMenu.vue';
import CopyButton from './CopyButton.vue';
import IconButton from './IconButton.vue';

/** A picture over the whole window */
const props = defineProps<{ modelValue: boolean; imageSrc: string }>();
const emit = defineEmits<{ 'update:modelValue': [open: boolean] }>();

const copyButton = useTemplateRef('copyButton');
const close = () => emit('update:modelValue', false);

async function download() {
  try {
    await downloadPicture(props.imageSrc);
  } catch (error) {
    notify({ kind: 'error', title: "Couldn't download the image", text: error instanceof Error ? error.message : undefined });
  }
}

/** It goes to where links open, which may be behind this */
function openInBrowser() {
  openLink(props.imageSrc);
  close();
}

const actions = computed(() => [
  { label: 'Download image', icon: Download, run: download },
  // One that is the app's own, or is written out in its address, has nowhere else to be opened
  ...(webUrlProblem(props.imageSrc) ? [] : [{ label: 'Open in browser', icon: ExternalLink, run: openInBrowser }]),
]);

useTrackedMenuOpen(() => props.modelValue);
const { giveBack } = useFocusBack(() => props.modelValue);
</script>
