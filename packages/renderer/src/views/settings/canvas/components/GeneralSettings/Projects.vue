<template>
  <div class="max-w-4xl">
    <p class="text-sm text-neutral-500 mb-6"> Manage your projects. Each project can contain multiple directories. </p>

    <ArrangeableList
      :identifier="'settings-projects'"
      :group="reorderGroup"
      :targets="[reorderGroup]"
      :list="projects"
      :options="arrangeableOptions"
      class="settings-projects-list space-y-3"
      @drop-item="reorderProject"
    >
      <template #default="{ item: project }">
        <div class="border border-neutral-700/50 rounded-lg bg-neutral-900">
          <!-- Project Header -->
          <div class="flex items-center gap-2 px-3 py-2 border-b border-neutral-700/30">
            <ReorderHandle
              :name="project.name"
              :index="projects.indexOf(project)"
              :count="projects.length"
              :size="14"
              @move="moveProject"
            />
            <ColorPicker v-model="project.color" trigger-class="w-5 h-5 flex-shrink-0" title="Change project color" @change="save" />

            <!-- Project Name -->
            <input
              v-model="project.name"
              type="text"
              placeholder="Project name"
              aria-label="Project name"
              class="flex-1 px-2 py-1 bg-neutral-800 border border-neutral-700/50 rounded text-white placeholder-neutral-600 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500/50 hover:border-neutral-600 transition-all"
              @input="debouncedSave"
            />

            <!-- Add Directory Button -->
            <button
              @click="addDirectoryToProject(projects.indexOf(project))"
              class="px-2 py-1 text-xs text-neutral-200 bg-neutral-700/50 hover:text-white hover:bg-neutral-700 rounded transition-all flex items-center gap-1"
              title="Add directory"
            >
              <Plus class="w-3 h-3" />
              Add Directory
            </button>

            <!-- Remove Project Button -->
            <button
              @click="confirmRemoveProject(project)"
              class="p-1 text-neutral-400 hover:text-red-400 hover:bg-red-500/10 rounded transition-all flex-shrink-0"
              title="Remove project"
            >
              <X class="w-3.5 h-3.5" />
            </button>
          </div>

          <!-- Directories List -->
          <div class="p-2 flex flex-wrap gap-2">
            <div
              v-for="(directory, dIndex) in project.directories || []"
              :key="`dir-${projects.indexOf(project)}-${dIndex}`"
              :class="[
                'inline-flex items-center gap-1.5 px-2 py-1 rounded text-xs',
                dIndex === 0 ? 'bg-neutral-800/80 border border-neutral-700/50' : 'bg-neutral-800/40',
              ]"
              :style="dIndex === 0 ? { borderLeftColor: project.color, borderLeftWidth: '2px' } : {}"
            >
              <!-- Directory Path -->
              <span class="text-neutral-400 font-mono" :title="directory">
                {{ getDirectoryName(directory) }}
              </span>

              <!-- Remove Directory Button -->
              <button
                @click="confirmRemoveDirectory(projects.indexOf(project), dIndex)"
                class="p-0.5 text-neutral-500 hover:text-red-400 hover:bg-red-500/10 rounded transition-all"
                :title="dIndex === 0 && project.directories.length === 1 ? 'Cannot remove the only directory' : 'Remove directory'"
                :disabled="dIndex === 0 && project.directories.length === 1"
                :class="{ 'opacity-30 cursor-not-allowed': dIndex === 0 && project.directories.length === 1 }"
              >
                <X class="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      </template>
    </ArrangeableList>

    <!-- Add Project Button -->
    <button
      @click="addProject"
      class="flex items-center gap-2 px-4 py-2 mt-3 text-sm font-medium transition-colors border-2 border-dashed rounded-md border-neutral-700 text-neutral-400 hover:border-neutral-600 hover:text-neutral-300"
    >
      <Plus class="w-3.5 h-3.5" />
      Add Project
    </button>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { Plus, X } from 'lucide-vue-next';
import { ArrangeableList, type MovingItem } from 'vue-arrange';
import { moved } from '@apackdev/ui/composables/useMoveKeys';
import { useDebouncedSave } from '@apackdev/ui/composables/useDebounce';
import ReorderHandle from '@apackdev/ui/design/ReorderHandle';
import ColorPicker, { DEFAULT_COLORS } from '@apackdev/ui/design/ColorPicker';
import { useWindowSettingsSnapshot } from '@/runtime/settings';
import { confirm, notify, type SettingUpdate } from '@apackdev/sdk/fe';
import type { AppProject } from '@apackdev/sdk/types';

interface Props {
  settings?: AppProject[];
}

const props = withDefaults(defineProps<Props>(), {
  settings: undefined,
});

const emit = defineEmits<{
  'update-setting': [SettingUpdate];
}>();

const copyProjects = (values: AppProject[] = []) => values.map((project) => ({ ...project, directories: [...project.directories] }));
const projects = ref(copyProjects(props.settings));
const snapshot = useWindowSettingsSnapshot();
let original = copyProjects(props.settings);
let runId = snapshot.value?.runId;

// Reorder
const reorderGroup = Symbol('settings-projects');
const arrangeableOptions = {
  handle: true,
  liftDelay: 100,
  hoverClass: 'shadow-lg shadow-black/40 scale-[1.02] cursor-grabbing',
  pickedItemClass: 'opacity-30',
};

watch(
  () => [props.settings, snapshot.value?.runId] as const,
  ([value, nextRun]) => {
    const incoming = copyProjects(value);
    const shown = JSON.stringify(projects.value);
    const isSaved = shown === JSON.stringify(incoming);
    // Preserve unsaved edits; their comparison still names the original value and backend run.
    if (!isSaved && shown !== JSON.stringify(original)) return;
    // Other objects are drawn as other rows, which take the focus from the one being edited
    if (!isSaved) projects.value = incoming;
    original = copyProjects(incoming);
    runId = nextRun;
  },
  { deep: true },
);

function reorderProject(moving: MovingItem<AppProject>) {
  if (!moving.destination?.listItems) return;
  projects.value = [...moving.destination.listItems];
  save();
}

/** Saved once the keys rest, since a save names the value it replaces and the one before it may still be on its way */
function moveProject(from: number, to: number) {
  projects.value = moved(projects.value, from, to);
  debouncedSave();
}

const { debounced: debouncedSave, cancel: cancelSave } = useDebouncedSave(save);

// Helper to get directory name from path
const getDirectoryName = (path: string) => {
  if (!path) return 'No directory';
  const parts = path.split('/').filter(Boolean);
  return parts.slice(-2).join('/') || path;
};

// Project management
const addProject = async () => {
  if (!window.electronAPI?.fileUtils.selectDirectory) {
    console.error('Directory selection API not available');
    return;
  }

  try {
    const directoryPath = await window.electronAPI.fileUtils.selectDirectory();
    if (!directoryPath) return;

    // Check for duplicates
    const allDirectories = projects.value.flatMap((p) => p.directories || []);
    if (allDirectories.includes(directoryPath)) {
      notify({ kind: 'warning', title: 'This directory is already added to a project' });
      return;
    }

    const name = directoryPath.split('/').filter(Boolean).pop() || 'Unnamed';
    const color = DEFAULT_COLORS[projects.value.length % DEFAULT_COLORS.length];

    projects.value.unshift({
      name,
      directories: [directoryPath],
      color,
    });
    save();
  } catch (error) {
    console.error('Error adding project:', error);
  }
};

const confirmRemoveProject = async (project: AppProject) => {
  if (!(await confirm({ title: `Remove “${project.name}” and all its directories?`, action: 'Remove', danger: true }))) return;
  // By what it is and not where: a list another window saved meanwhile holds other objects
  const index = projects.value.findIndex((each) => JSON.stringify(each) === JSON.stringify(project));
  if (index === -1) return;
  projects.value.splice(index, 1);
  save();
};

// Directory management
const addDirectoryToProject = async (pIndex: number) => {
  if (!window.electronAPI?.fileUtils.selectDirectory) {
    console.error('Directory selection API not available');
    return;
  }

  try {
    const directoryPath = await window.electronAPI.fileUtils.selectDirectory();
    if (!directoryPath) return;

    // Check for duplicates
    const allDirectories = projects.value.flatMap((p) => p.directories || []);
    if (allDirectories.includes(directoryPath)) {
      notify({ kind: 'warning', title: 'This directory is already added to a project' });
      return;
    }

    const project = projects.value[pIndex];
    if (!project.directories) {
      project.directories = [];
    }
    project.directories.push(directoryPath);
    save();
  } catch (error) {
    console.error('Error adding directory:', error);
  }
};

const confirmRemoveDirectory = (pIndex: number, dIndex: number) => {
  const project = projects.value[pIndex];

  if (!project.directories || project.directories.length === 0) {
    return;
  }

  // Don't allow removing the only directory
  if (project.directories.length === 1) {
    return;
  }

  projects.value[pIndex].directories.splice(dIndex, 1);
  save();
};

// Save functions
function save() {
  cancelSave();
  emit('update-setting', {
    path: [],
    value: copyProjects(projects.value),
    condition: runId ? { runId, expected: { exists: true, value: copyProjects(original) } } : undefined,
  });
}
</script>

<style scoped>
.settings-projects-list {
  list-style: none;
  padding: 0;
  margin: 0;
}

:deep(.cursor-grabbing) {
  position: fixed !important;
  border-radius: 0.375rem;
}

:deep(.arrangeable-list__transition-all) {
  transition-duration: 0s;
}
</style>
