<template>
  <div ref="container" class="overflow-hidden rounded-lg border border-line bg-surface text-xs">
    <Tooltip v-if="filePath" :text="filePath">
      <p class="flex h-8 items-center gap-2 border-b border-line px-3 text-fg-muted">
        <FileCode :size="14" class="shrink-0" aria-hidden="true" />
        <span class="truncate">{{ fileName }}</span>
      </p>
    </Tooltip>

    <div v-if="toolName === 'Edit' || toolName === 'Write'" class="h-48">
      <pre v-if="!isNear" class="h-full overflow-hidden p-3 font-mono leading-relaxed text-fg-subtle">{{ firstLines }}</pre>
      <DiffEditor
        v-else-if="toolName === 'Edit'"
        inline
        readonly
        :original="field('old_string')"
        :modified="field('new_string')"
        :language="language"
        :label="`Changes to ${fileName}`"
      />
      <CodeEditor v-else readonly :value="written" :language="language" :label="`Contents of ${fileName}`" />
    </div>

    <pre
      v-else-if="toolName === 'Bash'"
      class="whitespace-pre-wrap break-words bg-sunken p-3 font-mono leading-relaxed text-fg"
    ><span class="select-none text-fg-subtle">$ </span>{{ field('command') }}</pre>

    <Disclosure v-else :label="`View input (${formatCount(Object.keys(input).length, 'field')})`">
      <pre class="max-h-64 overflow-auto border-t border-line bg-sunken p-3 font-mono leading-relaxed text-fg">{{
        JSON.stringify(input, null, 2)
      }}</pre>
    </Disclosure>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { FileCode } from 'lucide-vue-next';
import CodeEditor from '@apackdev/ui/design/CodeEditor';
import DiffEditor from '@apackdev/ui/design/DiffEditor';
import Disclosure from '@apackdev/ui/design/Disclosure';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { formatCount } from '@apackdev/ui/format';
import { getLanguageFromPath } from '@apackdev/ui/monaco/languages';

const { toolName, input = {} } = defineProps<{
  toolName: string;
  input?: Record<string, unknown>;
}>();

/** What the tool was given as `name`, where that is text */
const field = (name: string) => {
  const value = input[name];
  return typeof value === 'string' ? value : '';
};

const filePath = computed(() => field('file_path') || field('path'));
const fileName = computed(() => filePath.value.slice(filePath.value.lastIndexOf('/') + 1));
const language = computed(() => getLanguageFromPath(fileName.value));

/** As much of a written file as tells what it is */
const MAX_WRITTEN = 2000;
const written = computed(() => {
  const content = field('content') || field('file_text');
  return content.length > MAX_WRITTEN ? `${content.slice(0, MAX_WRITTEN)}\n… (truncated)` : content;
});

/** Stands in for the editor until there is one */
const firstLines = computed(() => (field('new_string') || field('old_string') || written.value).split('\n').slice(0, 10).join('\n'));

// A thread can hold hundreds of these, so each has its editor only once it is near the part of the thread in view
const container = useTemplateRef<HTMLElement>('container');
const isNear = ref(false);
let observer: IntersectionObserver | undefined;
onMounted(() => {
  observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      isNear.value = true;
      observer?.disconnect();
    },
    { rootMargin: '200px' },
  );
  observer.observe(container.value!);
});
onBeforeUnmount(() => observer?.disconnect());
</script>
