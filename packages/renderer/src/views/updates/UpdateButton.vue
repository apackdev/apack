<template>
  <div v-if="update" class="mb-3 flex shrink-0 justify-center">
    <Popover v-model:open="isOpen" :label="title" side="right" align="end" content-class="w-96">
      <template #trigger>
        <IconButton :icon="CircleArrowUp" :label="says" size="lg" side="right">
          <span v-if="dot" class="absolute right-1.5 top-1.5 h-2 w-2 rounded-full" :class="dot" aria-hidden="true" />
        </IconButton>
      </template>
      <UpdateNotice
        :update="update"
        :title="title"
        @install="bridge?.install()"
        @cancel="bridge?.cancel()"
        @restart="bridge?.restart()"
        @open-page="openPage(update.page)"
      />
    </Popover>
  </div>
</template>

<script setup lang="ts">
// The newer version there is of the app, for as long as there is one: the main process has looked for it
import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { CircleArrowUp } from 'lucide-vue-next';
import type { _AppUpdate, _HostBridge } from '@apackdev/sdk/fe';
import IconButton from '@apackdev/ui/design/IconButton';
import Popover from '@apackdev/ui/design/Popover';
import UpdateNotice from './UpdateNotice.vue';

const bridge = (window.electronAPI as _HostBridge | undefined)?.update;

/** Undefined until something is heard of it */
const update = shallowRef<_AppUpdate | null>();
void bridge?.get().then((now) => {
  if (update.value === undefined) update.value = now;
});
onScopeDispose(
  bridge?.onChange((now) => {
    update.value = now;
  }) ?? (() => {}),
);

const isOpen = ref(false);
onScopeDispose(
  bridge?.onOpen(() => {
    isOpen.value = true;
  }) ?? (() => {}),
);

const openPage = (page: string) => void window.electronAPI?.shell.openExternal(page);

const isThere = computed(() => update.value?.step.is === 'downloading' && update.value.step.part === 1);
const title = computed(() => {
  if (!update.value) return '';
  const name = `apack ${update.value.version}`;
  return {
    available: `${name} is available`,
    downloading: isThere.value ? `Checking ${name}…` : `Downloading ${name}…`,
    ready: `${name} is ready`,
    failed: `${name} wasn't installed`,
  }[update.value.step.is];
});
const says = computed(() => {
  const step = update.value?.step;
  return step?.is === 'downloading' && !isThere.value ? `${title.value} ${Math.round(step.part * 100)}%` : title.value;
});

/** Whether there is something for the person to do about it */
const dot = computed(
  () => update.value && { available: 'bg-success', downloading: undefined, ready: 'bg-success', failed: 'bg-danger' }[update.value.step.is],
);
</script>
