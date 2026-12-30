<template>
  <div class="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4 text-sm">
    <h2 class="flex-1 font-medium" aria-live="polite">{{ title }}</h2>
    <span v-if="step.is === 'downloading' && step.part < 1" class="tabular-nums text-fg-muted">{{ Math.round(step.part * 100) }}%</span>
  </div>
  <div class="min-h-0 space-y-3 overflow-y-auto px-4 py-3 text-sm">
    <Banner v-if="problem" tone="danger" inset>{{ problem }}</Banner>
    <p v-if="!restarts" class="text-fg-muted">You have {{ update.current }}. What is new and the installer are on its page.</p>
    <p v-else-if="step.is === 'failed'" class="text-fg-muted">You still have {{ update.current }}.</p>
    <p v-else class="text-fg-muted">
      You have {{ update.current }}.
      <Button variant="link" tone="accent" @click="emit('openPage')">What's new</Button>
    </p>
    <template v-if="restarts">
      <p v-if="step.is === 'downloading'">
        {{ restartsByItself ? "apack restarts when it's done, unless you close this." : 'apack waits for you before it restarts.' }}
      </p>
      <p v-else-if="step.is === 'ready'">It is installed when apack restarts, or the next time you quit.</p>
      <div v-if="underWay.lines.length > 0">
        <p>Restarting ends what is going on:</p>
        <ul class="mt-1 list-disc pl-5 text-fg-muted">
          <li v-for="line in underWay.lines" :key="line">
            <span class="line-clamp-2 break-words">{{ line }}</span>
          </li>
        </ul>
      </div>
      <p v-if="!underWay.isComplete" class="late text-fg-muted">Still checking what is going on…</p>
      <p class="text-fg-muted">Save your work first: what isn't saved is lost.</p>
    </template>
  </div>
  <div class="flex shrink-0 justify-end gap-2 border-t border-line px-4 py-2">
    <Button v-if="step.is === 'downloading'" @click="cancel">Cancel</Button>
    <Button v-else-if="step.is === 'ready'" variant="solid" tone="accent" @click="emit('restart')">Restart now</Button>
    <template v-else-if="step.is === 'failed'">
      <Button @click="emit('openPage')">Open its page</Button>
      <Button variant="solid" tone="accent" @click="install">Try again</Button>
    </template>
    <Button v-else-if="step.canInstall" variant="solid" tone="accent" @click="install">Update and restart</Button>
    <Button v-else variant="solid" tone="accent" @click="emit('openPage')">Open its page</Button>
  </div>
</template>

<script setup lang="ts">
// What a person sees of a newer version: how far it is, and what the restart that it ends in would interrupt
import { computed, shallowRef, watch } from 'vue';
import type { _AppUpdate } from '@apackdev/sdk/fe';
import Banner from '@apackdev/ui/design/Banner';
import Button from '@apackdev/ui/design/Button';
import { useUnderWay } from '@/runtime/under-way';

const props = defineProps<{ update: _AppUpdate; title: string }>();

const emit = defineEmits<{
  /** It is to be downloaded, checked and put beside the app */
  install: [];
  cancel: [];
  /** The app is to restart as the new version */
  restart: [];
  /** The page of the new version is to be opened */
  openPage: [];
}>();

const step = computed(() => props.update.step);
const problem = computed(() => {
  if (step.value.is === 'failed') return step.value.message;
  return step.value.is === 'ready' ? step.value.refusal : undefined;
});
/** Whether going on with it restarts the app */
const restarts = computed(() => step.value.is !== 'available' || step.value.canInstall);

const underWay = useUnderWay();
/** What the person was shown as going on when they asked for the update and the restart: it may end. Nothing once they gave it up */
const accepted = shallowRef<readonly string[] | undefined>([]);
const install = () => {
  accepted.value = underWay.value.lines;
  emit('install');
};
const cancel = () => {
  accepted.value = undefined;
  emit('cancel');
};

// The restart was asked for along with the update. It waits for the person all the same once they have closed this, which
// nothing here outlives, or when something goes on that they weren't shown. It may still be ready after they gave it up
const restartsByItself = computed(() => {
  const { value: shown } = accepted;
  return shown !== undefined && underWay.value.isComplete && underWay.value.lines.every((line) => shown.includes(line));
});
watch(step, (now, before) => {
  if (before.is === 'downloading' && now.is === 'ready' && restartsByItself.value) emit('restart');
});
</script>

<style scoped>
/* What goes on is known in a moment, and nothing flashes up for it */
.late {
  animation: appear 0s 300ms backwards;
}
@keyframes appear {
  from {
    visibility: hidden;
  }
}
</style>
