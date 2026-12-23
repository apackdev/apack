<template>
  <SettingsPage v-bind="$props">
    <template #actions>
      <SaveStatus v-bind="save" class="mr-2" />
      <Button :icon="Plus" @click="addProject">Add project…</Button>
    </template>

    <ReorderList v-if="projects.length" :items="projects" :name-of="nameOf" class="gap-3" @reorder="keepNow">
      <template #default="{ item: project, handle }">
        <div role="group" :aria-label="nameOf(project)" class="rounded-lg border border-line">
          <div class="flex items-center gap-2 border-b border-line px-3 py-2">
            <ReorderHandle v-bind="handle" :size="14" />
            <ColorPicker
              size="sm"
              :label="`Color of ${nameOf(project)}`"
              :model-value="project.color"
              @update:model-value="(color) => color && change(project, { color })"
            />
            <TextField
              class="flex-1"
              label="Project name"
              hide-label
              placeholder="Project name"
              :model-value="project.name"
              @update:model-value="(name) => rename(project, name)"
            />
            <Button variant="ghost" size="sm" :icon="Plus" @click="addDirectory(project)">Add directory…</Button>
            <IconButton :icon="Trash2" :label="`Remove ${nameOf(project)}`" @click="remove(project)" />
          </div>
          <ul class="flex flex-wrap gap-2 p-3">
            <li
              v-for="(directory, index) in project.directories"
              :key="directory"
              class="flex min-w-0 items-center gap-1 rounded-md bg-raised py-0.5 pl-2 pr-0.5"
              :style="index === 0 && { boxShadow: `inset 2px 0 0 ${project.color}` }"
            >
              <span class="truncate font-mono text-xs text-fg-muted" :title="directory">{{ shortPath(directory) }}</span>
              <IconButton
                size="sm"
                :icon="X"
                :label="project.directories.length === 1 ? 'A project keeps one directory' : `Remove ${shortPath(directory)}`"
                :disabled="project.directories.length === 1"
                @click="change(project, { directories: project.directories.filter((each) => each !== directory) })"
              />
            </li>
          </ul>
        </div>
      </template>
    </ReorderList>
    <EmptyState
      v-else
      :icon="FolderOpen"
      title="No projects yet"
      text="Add a directory you work in, and the app offers it wherever one is asked for."
    />
  </SettingsPage>
</template>

<script setup lang="ts">
import { FolderOpen, Plus, Trash2, X } from 'lucide-vue-next';
import { confirm, notify, useAppSettings, useSavedSetting } from '@apackdev/sdk/fe';
import type { AppProject } from '@apackdev/sdk/types';
import { isEqual } from '@apackdev/sdk/utils/pure';
import { useDebouncedSave } from '@apackdev/ui/composables/useDebounce';
import Button from '@apackdev/ui/design/Button';
import ColorPicker, { DEFAULT_COLORS } from '@apackdev/ui/design/ColorPicker';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import ReorderHandle from '@apackdev/ui/design/ReorderHandle';
import ReorderList from '@apackdev/ui/design/ReorderList';
import TextField from '@apackdev/ui/design/TextField';
import SaveStatus from '@/views/settings/SaveStatus.vue';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';
import { useSettingsSaves } from '@/views/settings/save';

defineProps<PageHeading>();

const app = useAppSettings();
const { save, update } = useSettingsSaves();
const { value: projects, change: keep } = useSavedSetting(
  () => app.value?.projects ?? [],
  (value) => update({ kind: 'app' }, ['projects'], value),
);

const nameOf = ({ name }: AppProject) => name || 'Unnamed project';
/** The last two folders of a path, which tell one checkout from another */
const shortPath = (path: string) => path.split(/[\\/]/).filter(Boolean).slice(-2).join('/') || path;

const { debounced: keepSoon, cancel } = useDebouncedSave((renamed: AppProject) => {
  // Another window's list may have taken its place meanwhile
  if (projects.value.includes(renamed)) keep(projects.value.slice());
});

/** Saves the list, with a name in it that is still being typed */
function keepNow(next: AppProject[]) {
  cancel();
  keep(next);
}

// A project is changed where it is: its row is drawn from this very object, and keeps the focus that is in it
function change(project: AppProject, changes: Partial<AppProject>) {
  Object.assign(project, changes);
  keepNow(projects.value.slice());
}

function rename(project: AppProject, name: string) {
  project.name = name;
  keepSoon(project);
}

/** A directory the user chose, that no project has */
async function chooseDirectory(): Promise<string | undefined> {
  const directory = await window.electronAPI?.fileUtils.selectDirectory();
  if (!directory) return undefined;
  const owner = projects.value.find(({ directories }) => directories.includes(directory));
  if (!owner) return directory;
  notify({ kind: 'warning', title: `This directory is already in ${nameOf(owner)}` });
}

async function addProject() {
  const directory = await chooseDirectory();
  if (!directory) return;
  const color = DEFAULT_COLORS[projects.value.length % DEFAULT_COLORS.length];
  keepNow([{ name: shortPath(directory).split('/').at(-1)!, directories: [directory], color }, ...projects.value]);
}

async function addDirectory(project: AppProject) {
  const directory = await chooseDirectory();
  if (directory) change(project, { directories: [...project.directories, directory] });
}

async function remove(project: AppProject) {
  if (!(await confirm({ title: `Remove “${nameOf(project)}”?`, text: 'Its directories stay on disk.', action: 'Remove', danger: true })))
    return;
  // By what it is and not where: another window may have saved the list while the question was open
  const at = projects.value.findIndex((each) => isEqual(each, project));
  if (at !== -1) keepNow(projects.value.filter((_each, index) => index !== at));
}
</script>
