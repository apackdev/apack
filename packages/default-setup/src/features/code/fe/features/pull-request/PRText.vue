<template>
  <div class="pr-text min-w-0">
    <TiptapEditor mode="viewer" :model-value="text" @image-click="showPicture" />
    <ImageLightbox v-model="isPictureOpen" :image-src="picture" />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import ImageLightbox from '@apackdev/ui/design/ImageLightbox';

/** A description or a comment, to be read */
defineProps<{ text: string }>();

const picture = ref('');
const isPictureOpen = ref(false);
function showPicture(source: string) {
  picture.value = source;
  isPictureOpen.value = true;
}
</script>

<style scoped>
/* As small as the rest of the panel, where the theme of the text is that of a page */
.pr-text :deep(.ProseMirror) {
  font-size: 0.75rem;
}
.pr-text :deep(.ProseMirror img) {
  width: auto;
  max-height: 200px;
  object-fit: contain;
}
</style>
