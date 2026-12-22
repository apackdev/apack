<template>
  <div class="py-1 px-1 mr-2">
    <div class="flex items-center text-xs min-w-0">
      <DropdownMenuRoot :open="menuOpen" @update:open="menuOpen = $event">
        <DropdownMenuTrigger as-child>
          <button
            @click.capture="
              (e: MouseEvent) => {
                e.stopImmediatePropagation();
                menuOpen = true;
              }
            "
            @contextmenu.prevent="menuOpen = true"
            class="flex items-center gap-1 mx-1 px-1 py-1 transition-all rounded hover:bg-neutral-800 text-neutral-400 hover:text-neutral-200 font-medium min-w-0"
            :title="baseDirectory"
          >
            <ChevronDown :size="14" class="shrink-0" />
            <span class="truncate">{{ directoryName }}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent
            class="min-w-[160px] bg-neutral-900 border border-neutral-700 rounded-md shadow-lg py-1 z-50"
            :side-offset="5"
            align="start"
          >
            <DropdownMenuSub v-if="allProjects.length > 0">
              <DropdownMenuSubTrigger
                class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-neutral-200 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
              >
                <Layers class="w-4 h-4" />
                <span class="flex-1">Open Project</span>
                <ChevronRight class="w-3 h-3 text-neutral-500" />
              </DropdownMenuSubTrigger>
              <DropdownMenuPortal>
                <DropdownMenuSubContent
                  class="min-w-[180px] max-h-[300px] overflow-auto bg-neutral-900 border border-neutral-700 rounded-md shadow-lg py-1 z-50"
                  :side-offset="4"
                >
                  <template v-for="({ project }, idx) in allProjects" :key="project.name">
                    <DropdownMenuSeparator v-if="Number(idx) > 0" class="h-px my-1 bg-neutral-700" />
                    <DropdownMenuLabel class="flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-neutral-400">
                      <div class="w-2 h-2 rounded-full flex-shrink-0" :style="{ backgroundColor: project.color }" />
                      {{ project.name }}
                    </DropdownMenuLabel>
                    <DropdownMenuItem
                      v-for="dir in project.directories"
                      :key="dir"
                      @select="$emit('open-project-directory', dir)"
                      class="flex items-center gap-2 px-3 pl-7 py-1.5 text-sm transition-colors cursor-pointer text-neutral-300 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
                      :title="dir"
                    >
                      {{ getShortenedPath(dir) }}
                    </DropdownMenuItem>
                  </template>
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
            <DropdownMenuSeparator v-if="allProjects.length > 0" class="h-px my-1 bg-neutral-700" />
            <DropdownMenuItem
              @select="$emit('open-directory')"
              class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-neutral-200 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
            >
              <FolderOpen class="w-4 h-4" />
              Open Directory
            </DropdownMenuItem>
            <DropdownMenuItem
              @select="$emit('open-terminal')"
              class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-neutral-200 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
            >
              <Terminal class="w-4 h-4" />
              Open Terminal Here
            </DropdownMenuItem>
            <DropdownMenuItem
              @select="copyPath()"
              class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-neutral-200 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
            >
              <Copy class="w-4 h-4" />
              Copy Path
            </DropdownMenuItem>
            <DropdownMenuItem
              @select="openInFinder()"
              class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-neutral-200 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
            >
              <FolderOpen class="w-4 h-4" />
              Open in Finder
            </DropdownMenuItem>
            <DropdownMenuSeparator class="h-px my-1 bg-neutral-700" />
            <DropdownMenuItem
              @select="$emit('refresh')"
              class="flex items-center gap-2 px-3 py-2 text-sm transition-colors cursor-pointer text-neutral-200 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none"
            >
              <RefreshCw class="w-4 h-4" />
              Refresh
            </DropdownMenuItem>
            <ProjectMenuItems
              :directory-path="baseDirectory"
              :show-separator="true"
              :ItemComponent="DropdownMenuItem"
              :SeparatorComponent="DropdownMenuSeparator"
              :SubComponent="DropdownMenuSub"
              :SubTriggerComponent="DropdownMenuSubTrigger"
              :SubContentComponent="DropdownMenuSubContent"
              :PortalComponent="DropdownMenuPortal"
              :CheckboxItemComponent="DropdownMenuCheckboxItem"
              :ItemIndicatorComponent="DropdownMenuItemIndicator"
            />
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DropdownMenuRoot,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItemIndicator,
  DropdownMenuSeparator,
} from 'reka-ui';
import { FolderOpen, Layers, ChevronDown, ChevronRight, Terminal, Copy, RefreshCw } from 'lucide-vue-next';
import ProjectMenuItems from './ProjectMenuItems.vue';
import { useProjectActions } from '../composables/useProjectActions.ts';
import { useTrackedMenuOpen } from '@apackdev/sdk/fe';

const props = defineProps<{
  baseDirectory: string;
}>();

defineEmits<{
  'open-directory': [];
  'open-terminal': [];
  'open-project-directory': [path: string];
  'refresh': [];
}>();

const copyPath = () => navigator.clipboard.writeText(props.baseDirectory);
const openInFinder = () => window.electronAPI?.shell.showItemInFolder(props.baseDirectory);
const menuOpen = ref(false);
useTrackedMenuOpen(menuOpen);

const { allProjects } = useProjectActions();

const directoryName = computed(() => {
  return props.baseDirectory.split('/').pop() || '';
});

const getShortenedPath = (path: string) => {
  if (!path) return path;
  const parts = path.split('/').filter(Boolean);
  return parts.slice(-2).join('/') || path;
};
</script>
