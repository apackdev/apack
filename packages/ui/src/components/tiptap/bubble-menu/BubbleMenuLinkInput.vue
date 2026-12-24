<template>
  <form v-if="isShown" novalidate class="flex items-start gap-1 border-t border-line p-1" @submit.prevent="apply">
    <TextField
      ref="field"
      v-model="address"
      type="url"
      label="Link address"
      hide-label
      size="sm"
      placeholder="Paste or type a link"
      class="w-60"
      :error="problem"
    />
    <Button type="submit" size="sm" variant="solid" tone="accent">Apply</Button>
    <IconButton v-if="isLink" :icon="Unlink" label="Remove link" size="sm" @click="remove" />
  </form>
</template>

<script setup lang="ts">
import { nextTick, ref, useTemplateRef, watch } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import { Unlink } from 'lucide-vue-next';
import Button from '../../../design/Button.vue';
import IconButton from '../../../design/IconButton.vue';
import TextField from '../../../design/TextField.vue';
import { onEditor } from '../internal/on-editor.ts';

const props = defineProps<{ editor: Editor }>();

const isShown = ref(false);
const isLink = ref(false);
const address = ref('');
const problem = ref<string>();
const field = useTemplateRef('field');

const hide = () => (isShown.value = false);
onEditor(props.editor, 'selectionUpdate', hide);
watch(address, () => (problem.value = undefined));

async function show() {
  const { href } = props.editor.getAttributes('link');
  address.value = href ?? '';
  isLink.value = !!href;
  isShown.value = true;
  await nextTick();
  field.value?.focus();
  field.value?.select();
}

function apply() {
  const href = address.value.trim();
  if (!href) return remove();
  // It is refused where it would run something, as `javascript:` does
  if (props.editor.chain().focus().setLink({ href }).run()) hide();
  else problem.value = "This address can't be used in a link";
}

function remove() {
  props.editor.chain().focus().unsetLink().run();
  hide();
}

defineExpose({ show, hide });
</script>
