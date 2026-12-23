<template>
  <div class="max-w-3xl">
    <!-- Header Section -->
    <div class="mb-8">
      <h2 class="text-xl font-semibold text-white mb-2">Keyboard Shortcuts</h2>
      <p class="text-sm text-neutral-500"> Configure keyboard shortcuts for common actions in the application. </p>
    </div>

    <!-- Form Fields -->
    <div class="space-y-6">
      <!-- Switch Surface Hotkeys -->
      <div class="group">
        <div class="flex gap-4 max-w-3xl">
          <KeyboardShortcutInput
            v-model="builtInHotkeys.switchSurfaceUp"
            id="switch-surface-up"
            label="Previous Surface"
            @change="updateHotkeys"
            container-class="flex-1"
            :show-reset-button="false"
          />

          <KeyboardShortcutInput
            v-model="builtInHotkeys.switchSurfaceDown"
            id="switch-surface-down"
            label="Next Surface"
            @change="updateHotkeys"
            container-class="flex-1"
            :show-reset-button="false"
          />
        </div>

        <p class="mt-2 text-xs text-neutral-600"> Navigate between surfaces using keyboard shortcuts </p>
      </div>

      <!-- Toggle Inspection Panel -->
      <div class="group">
        <div class="flex gap-4 max-w-3xl">
          <KeyboardShortcutInput
            v-model="builtInHotkeys.toggleInspectionPanel"
            id="toggle-inspection"
            label="Toggle Inspection Panel"
            @change="updateHotkeys"
            container-class="flex-1"
            :show-reset-button="false"
          />
          <div class="flex-1"></div>
          <!-- Empty spacer to maintain consistent width -->
        </div>
        <p class="mt-2 text-xs text-neutral-600"> Show or hide the inspection panel </p>
      </div>
    </div>

    <!-- Save status will be managed by parent -->
  </div>
</template>

<script setup lang="ts">
import { useSettingsDraft } from '@apackdev/sdk/fe';
import { useWindowSettingsSnapshot } from '@/runtime/settings';
import KeyboardShortcutInput from '@apackdev/ui/components/KeyboardShortcutInput';
import type { ApplicationHotkeys, KeyboardShortcut } from '@apackdev/sdk/types';
import type { SettingUpdate } from '@apackdev/sdk/fe';

interface Props {
  settings?: ApplicationHotkeys;
}

// `settings` is optional, so it is already undefined when the tab has no slice for this form; the forms read it
// with `?.`, so the default that turned it into null was never a distinction either of them could see.
const props = defineProps<Props>();

const emit = defineEmits<{
  'update-setting': [SettingUpdate];
}>();

// Copy each shortcut's array before editing or sending it; preserve optional fields such as global.
const copyShortcut = (shortcut?: KeyboardShortcut | null): KeyboardShortcut | undefined =>
  shortcut
    ? {
        ...shortcut,
        modifiers: [...shortcut.modifiers],
      }
    : undefined;

const snapshot = useWindowSettingsSnapshot();
const builtInHotkeys = useSettingsDraft(() => ({
  switchSurfaceUp: copyShortcut(props.settings?.switchSurfaceUp) ?? null,
  switchSurfaceDown: copyShortcut(props.settings?.switchSurfaceDown) ?? null,
  toggleInspectionPanel: copyShortcut(props.settings?.toggleInspectionPanel) ?? null,
}));

function updateHotkeys() {
  emit('update-setting', {
    path: [],
    value: Object.fromEntries(
      Object.entries(builtInHotkeys.value)
        .filter(([, shortcut]) => shortcut !== null)
        .map(([id, shortcut]) => [id, copyShortcut(shortcut)]),
    ),
    condition: snapshot.value
      ? {
          runId: snapshot.value.runId,
          expected: props.settings === undefined ? { exists: false } : { exists: true, value: JSON.parse(JSON.stringify(props.settings)) },
        }
      : undefined,
  });
}
</script>
