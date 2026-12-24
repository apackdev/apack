<template>
  <!-- Tab belongs to the text, so what leaves it is Escape and then Tab. The background is the editors' own (`theme.ts`),
       for what Monaco leaves unpainted, as it does the strip beside a diff. -->
  <div
    class="editor-frame relative w-full bg-surface"
    role="presentation"
    @keydown.capture="tabExit.keydownCapture"
    @keydown="tabExit.keydown"
    @mousedown.capture="tabExit.mousedown"
  >
    <div ref="host" class="absolute inset-0" />
    <div
      v-if="failure"
      role="alert"
      class="absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-y-auto p-2 text-center text-sm text-fg"
    >
      <p>Couldn't load the editor: {{ failure }}</p>
      <Button size="sm" @click="reloadWindow">Reload window</Button>
    </div>
    <div v-else-if="loading" class="absolute inset-0 flex items-center justify-center text-fg-subtle">
      <Spinner label="Loading the editor" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { effectScope, onMounted, onScopeDispose, ref, useTemplateRef } from 'vue';
import Button from '../design/Button.vue';
import Spinner from '../design/Spinner.vue';
import { createCodeTabExit } from './internal/tab-exit.ts';
import { loadMonaco, type Monaco } from './load.ts';

const props = defineProps<{
  /**
   * Makes the editor in `element`, once Monaco is here. What it watches stops and what it hands `onScopeDispose` runs
   * as the frame goes, before its elements do.
   */
  create: (monaco: Monaco, element: HTMLElement) => void;
}>();

const host = useTemplateRef<HTMLElement>('host');
const tabExit = createCodeTabExit();
const loading = ref(true);
const failure = ref<string>();
const scope = effectScope();

onMounted(async () => {
  try {
    const monaco = await loadMonaco();
    // The frame can go while Monaco loads
    if (scope.active) scope.run(() => createIn(host.value!, monaco));
  } catch (error) {
    console.error('The editor could not be loaded:', error);
    failure.value = error instanceof Error ? error.message : String(error);
  } finally {
    loading.value = false;
  }
});

function createIn(element: HTMLElement, monaco: Monaco) {
  props.create(monaco, element);
  // For its menus and its tooltips Monaco keeps the element of an editor that is gone. Once out of the frame, that is all
  // it keeps: the frame would bring the component it is in, and every one around that
  onScopeDispose(() => element.remove());
}

/** What can bring an editor that failed to load: the page itself has no second try (`loadMonaco`) */
const reloadWindow = () => window.electronAPI?.apiStatus.reload();
</script>

<style scoped>
/* An editor fills its place, and can be seen in one that has no height. In `:where`, which has no weight: a height that
   an editor is given where it is drawn counts, whichever of the two comes first in the stylesheet */
:where(.editor-frame) {
  height: 100%;
  min-height: 100px;
}

/* What Monaco opens over its text it opens over the app around the editor too */
.editor-frame :deep(:is(.monaco-hover, .monaco-editor-overlaymessage, .zone-widget)) {
  z-index: 100 !important;
}
.editor-frame :deep(.suggest-widget) {
  z-index: 1000 !important;
}
.editor-frame :deep(.suggest-details) {
  z-index: 1001 !important;
}

/* Monaco's find bar is only moved out of sight when it closes, and its switches would still take the focus there. They go
   when the bar has */
.editor-frame :deep(.find-widget:not(.visible) .monaco-custom-toggle) {
  visibility: hidden;
  transition: visibility 200ms;
}

/* What of a diff is in sight is marked on the ruler beside it, three times as wide as a scrollbar: as strong as one, it
   would be a grey bar over the changes the ruler is there to show, all the way down where the whole diff is in sight */
.editor-frame :deep(.diffOverview .diffViewport:not(:hover, :active)) {
  opacity: 0.4;
}

/* Monaco draws a button's tooltip outside the editor and over the button (monaco-editor#5177), where it would take the
   click. The rest of what it draws there, its menus among them, keeps its clicks. */
:global(.context-view:has(.monaco-hover[role='tooltip'])) {
  pointer-events: none !important;
}
</style>
