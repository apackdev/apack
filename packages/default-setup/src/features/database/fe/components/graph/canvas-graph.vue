<!--
  [GRAPH_EXPLORER_FF] PARKED — not wired into the app.

  Nothing imports this file. The database surface renders `../../canvas.vue`
  (see database/fe/surface.ts), so this subtree is unreachable: it contributes
  zero bytes to the bundle and @antv/g6 is never bundled.

  It is left as real (not commented-out) code deliberately — it currently
  typechecks clean, which is what makes it revivable. Commenting it out would
  drop it from `tsc` and let it rot.

  Sole consumer of @antv/g6, declared in packages/renderer/package.json.

  To revive: render <CanvasGraph /> from database/fe/canvas.vue, and declare
  @antv/g6 in the package that imports it.
-->
<template>
  <div class="flex w-full h-full overflow-hidden bg-neutral-900 dark:bg-gray-900">
    <!-- Schema Panel -->
    <div
      ref="schemaPanel"
      class="relative flex-shrink-0 overflow-hidden bg-neutral-800 border-r border-neutral-800 shadow-sm dark:bg-gray-800 dark:border-gray-700"
      :style="{ width: schemaPanelWidth + 'px' }"
    >
      <SchemaPanel />

      <!-- Resize Handle -->
      <ResizeHandle
        v-model:value="schemaPanelWidth"
        label="Resize schema panel"
        orientation="vertical"
        :min="minSchemaPanelWidth"
        :max="maxSchemaPanelWidth"
        :step="20"
        class="hover:bg-blue-500/20"
        @start="startResizeSchema"
      />
    </div>

    <!-- Main Content Area -->
    <div class="flex flex-1 min-w-0">
      <!-- Query Editor -->
      <div
        ref="queryPanel"
        class="relative overflow-hidden bg-neutral-800 shadow-sm dark:bg-gray-800"
        :style="{ width: queryPanelWidth + '%' }"
      >
        <QueryEditor :active-mode="activeMode" @update:active-mode="activeMode = $event" />

        <!-- Resize Handle -->
        <ResizeHandle
          v-model:value="queryPanelWidth"
          label="Resize query editor"
          orientation="vertical"
          :min="minQueryPanelWidth"
          :max="maxQueryPanelWidth"
          :step="5"
          class="hover:bg-blue-500/20"
          @start="startResizeQuery"
        />
      </div>

      <!-- Graph Explorer -->
      <div class="flex-1 overflow-hidden bg-neutral-800 shadow-sm dark:bg-gray-800">
        <GraphExplorer />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onUnmounted } from 'vue';
import SchemaPanel from '../SchemaPanel.vue';
import QueryEditor from '../QueryEditor.vue';
import ResizeHandle from '../ResizeHandle.vue';
import GraphExplorer from './graph-explorer/GraphExplorer.vue';

// Panel sizing
const schemaPanelWidth = ref(280);
const queryPanelWidth = ref(50); // percentage
const activeMode = ref<'query' | 'examples'>('query');
const minSchemaPanelWidth = 200;
const maxSchemaPanelWidth = 400;
const minQueryPanelWidth = 30;
const maxQueryPanelWidth = 70;

// Resize functionality
let isResizingSchema = false;
let isResizingQuery = false;
let startX = 0;
let startWidth = 0;

function startResizeSchema(e: MouseEvent) {
  isResizingSchema = true;
  startX = e.clientX;
  startWidth = schemaPanelWidth.value;
  document.addEventListener('mousemove', handleMouseMove);
  document.addEventListener('mouseup', handleMouseUp);
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
}

function startResizeQuery(e: MouseEvent) {
  isResizingQuery = true;
  startX = e.clientX;
  const mainContentWidth = window.innerWidth - schemaPanelWidth.value;
  startWidth = (queryPanelWidth.value * mainContentWidth) / 100;
  document.addEventListener('mousemove', handleMouseMove);
  document.addEventListener('mouseup', handleMouseUp);
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
}

function handleMouseMove(e: MouseEvent) {
  if (isResizingSchema) {
    const diff = e.clientX - startX;
    const newWidth = Math.max(minSchemaPanelWidth, Math.min(maxSchemaPanelWidth, startWidth + diff));
    schemaPanelWidth.value = newWidth;
  } else if (isResizingQuery) {
    const mainContentWidth = window.innerWidth - schemaPanelWidth.value;
    const diff = e.clientX - startX;
    const newWidthPx = startWidth + diff;
    const newWidthPercent = (newWidthPx / mainContentWidth) * 100;
    queryPanelWidth.value = Math.max(minQueryPanelWidth, Math.min(maxQueryPanelWidth, newWidthPercent));
  }
}

function handleMouseUp() {
  isResizingSchema = false;
  isResizingQuery = false;
  document.removeEventListener('mousemove', handleMouseMove);
  document.removeEventListener('mouseup', handleMouseUp);
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
}

onUnmounted(() => {
  document.removeEventListener('mousemove', handleMouseMove);
  document.removeEventListener('mouseup', handleMouseUp);
});
</script>
