<template>
  <div class="p-4">
    <div class="rounded-md overflow-hidden border border-neutral-800" style="height: 400px; max-height: 600px">
      <CodeEditor :value="formattedJson" language="json" readonly label="Result" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import CodeEditor from '@apackdev/ui/design/CodeEditor';

interface Props {
  data: unknown;
}

const props = defineProps<Props>();

const formattedJson = computed(() => {
  return JSON.stringify(props.data, null, 2);
});
</script>
