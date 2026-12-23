<template>
  <div
    ref="containerRef"
    class="tool-input-block rounded-lg border border-neutral-700/60 overflow-hidden text-xs font-mono bg-neutral-900/40"
  >
    <!-- File path header (Edit/Write/NotebookEdit) -->
    <div
      v-if="filePath"
      class="flex items-center gap-1.5 px-3 py-1.5 bg-neutral-800/60 border-b border-neutral-700/40 text-neutral-500 truncate"
      :title="filePath"
    >
      <FileCode class="w-3.5 h-3.5 flex-shrink-0 text-neutral-500" />
      <span class="truncate">{{ fileName }}</span>
    </div>

    <!-- Edit: Monaco diff viewer -->
    <template v-if="toolName === 'Edit'">
      <div class="h-48">
        <DiffEditor
          v-if="visible"
          inline
          readonly
          :original="field('old_string')"
          :modified="field('new_string')"
          :language="language"
          :label="`Changes to ${fileName}`"
        />
        <pre v-else class="p-3 h-full overflow-hidden text-neutral-500 leading-relaxed">{{ placeholderText }}</pre>
      </div>
    </template>

    <!-- Write: Monaco code preview -->
    <template v-else-if="toolName === 'Write'">
      <div class="h-48">
        <CodeEditor v-if="visible" readonly :value="truncatedContent" :language="language" :label="`Text of ${fileName}`" />
        <pre v-else class="p-3 h-full overflow-hidden text-neutral-500 leading-relaxed">{{ placeholderText }}</pre>
      </div>
    </template>

    <!-- Bash: command -->
    <template v-else-if="toolName === 'Bash'">
      <pre class="p-3 leading-relaxed whitespace-pre-wrap overflow-x-auto text-neutral-300">$ {{ input?.command }}</pre>
    </template>

    <!-- Other: collapsible JSON -->
    <template v-else>
      <details>
        <summary class="px-3 py-2 cursor-pointer text-neutral-400 hover:text-neutral-300 select-none">
          View input ({{ fieldCount }} {{ fieldCount === 1 ? 'field' : 'fields' }})
        </summary>
        <pre
          class="p-3 border-t border-neutral-700 leading-relaxed whitespace-pre overflow-x-auto text-neutral-300 max-h-64 overflow-y-auto"
          >{{ formattedJson }}</pre>
      </details>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { FileCode } from 'lucide-vue-next';
import CodeEditor from '@apackdev/ui/design/CodeEditor';
import DiffEditor from '@apackdev/ui/design/DiffEditor';
import { getLanguageFromPath } from '@apackdev/ui/monaco/languages';

const props = withDefaults(
  defineProps<{
    toolName: string;
    input?: Record<string, unknown>;
  }>(),
  {
    input: () => ({}),
  },
);

// A thread can hold hundreds of these, so each has its editor only once it is near the part of the thread in view
const containerRef = ref<HTMLElement>();
const visible = ref(false);
let observer: IntersectionObserver | null = null;

onMounted(() => {
  if (!containerRef.value) return;
  observer = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) {
        visible.value = true;
        observer?.disconnect();
        observer = null;
      }
    },
    { rootMargin: '200px' },
  );
  observer.observe(containerRef.value);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});

/** What the tool was given as `name`, where that is text */
const field = (name: string) => {
  const value = props.input?.[name];
  return typeof value === 'string' ? value : '';
};

const filePath = computed(() => field('file_path') || field('path') || null);

const fileName = computed(() => {
  if (!filePath.value) return '';
  return filePath.value.split('/').pop() || filePath.value;
});
const language = computed(() => getLanguageFromPath(fileName.value));

const MAX_CONTENT_LENGTH = 2000;
const truncatedContent = computed(() => {
  const content = field('content') || field('file_text');
  if (content.length > MAX_CONTENT_LENGTH) {
    return content.slice(0, MAX_CONTENT_LENGTH) + '\n… (truncated)';
  }
  return content;
});

const fieldCount = computed(() => Object.keys(props.input || {}).length);

const formattedJson = computed(() => JSON.stringify(props.input, null, 2));

const placeholderText = computed(() => {
  const text = props.toolName === 'Edit' ? field('new_string') || field('old_string') : field('content') || field('file_text');
  // Show first ~10 lines as a lightweight preview
  return text.split('\n').slice(0, 10).join('\n');
});
</script>
