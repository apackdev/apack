<template>
  <Banner v-if="text.theirs !== undefined" tone="warning" role="alert">
    {{ message }} What you typed isn't saved until you choose.
    <template #actions>
      <Button size="sm" @click="isComparing = true">Compare</Button>
      <Button size="sm" @click="take">Use the other</Button>
      <Button size="sm" variant="solid" tone="accent" @click="keep">Keep mine</Button>
      <Dialog
        v-model:open="isComparing"
        title="Which of the two?"
        description="Lines marked − are what is stored now, lines marked + are what you typed."
        size="lg"
      >
        <DiffEditor
          class="h-[60vh] rounded border border-line"
          :original="text.theirs"
          :modified="text.text"
          readonly
          label="What is different"
        />
        <template #footer>
          <Button @click="take">Use the other</Button>
          <Button variant="solid" tone="accent" @click="keep">Keep mine</Button>
        </template>
      </Dialog>
    </template>
  </Banner>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import Banner from '@apackdev/ui/design/Banner';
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
