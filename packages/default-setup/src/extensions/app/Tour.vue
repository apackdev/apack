<template>
  <!-- Drawn over the page: most of what is shown is the app's, outside the chat that this is a part of -->
  <Teleport to="body">
    <div ref="spot" class="spot" :style="{ positionAnchor: stop.about }" />
    <div data-testid="tour-ring" class="spot ring z-panel rounded-xl border-2 border-accent" :style="{ positionAnchor: stop.about }" />
  </Teleport>
  <Popover
    open
    stays-open
    label="Tour"
    :side="stop.in === 'chat' ? 'top' : 'right'"
    :anchor="beside"
    content-class="w-80 p-4"
    @update:open="emit('end')"
  >
    <div :id="id" aria-live="polite">
      <div class="flex items-center gap-2">
        <h2 class="min-w-0 flex-1 text-base font-semibold">{{ stop.title }}</h2>
        <Kbd v-if="shortcut" :shortcut="shortcut" />
      </div>
      <p class="mt-1 text-sm text-fg-muted">{{ stop.text }}</p>
    </div>
    <div class="mt-4 flex items-center gap-2">
      <span class="flex-1 text-xs text-fg-subtle">{{ at + 1 }} of {{ STOPS.length }}</span>
      <Button v-if="!isLast" variant="ghost" @click="emit('end')">Skip tour</Button>
      <Button variant="solid" tone="accent" autofocus :aria-describedby="id" @click="goOn">{{ isLast ? 'Done' : 'Next' }}</Button>
    </div>
  </Popover>
</template>

<script lang="ts">
interface Stop {
  /** What it is about, by its name in CSS (`anchor-name`) */
  about: string;
  /** Which part of the window that is in */
  in: 'chat' | 'toolbar';
  title: string;
  text: string;
  /** The window's command that does the same, whose keys are shown */
  command?: WindowCommand;
  /** The view it is about, which it opens */
  opens?: 'code';
}
type WindowCommand = 'palette' | 'next-attention';

/** What a new user needs first. Everything else can be found from the last of them */
const STOPS: readonly Stop[] = [
  {
    about: '--message-box',
    in: 'chat',
    title: 'Say what you want done',
    text: 'Describe a task in your own words, and the agent works on it here on your computer. Each task is a thread you can come back to.',
  },
  {
    about: '--agent-and-mode',
    in: 'chat',
    title: 'Choose who does it, and how',
    text: 'In Plan mode the agent changes nothing until you approve its plan. In Edit mode it starts right away.',
  },
  {
    about: '--toolbar-attention',
    in: 'toolbar',
    title: 'See what needs you',
    text: 'Agents keep working while you do something else. When one has a question or needs your approval, you find it here.',
    command: 'next-attention',
  },
  {
    about: '--toolbar-default-setup-code',
    in: 'toolbar',
    title: 'Look at the code yourself',
    text: 'Your files, search, terminals, source control and pull requests are here. The chat stays below.',
    opens: 'code',
  },
  {
    about: '--toolbar-search',
    in: 'toolbar',
    title: 'Find everything else',
    text: 'Threads, files, commands and settings. Pages, Flows, Scripts and the browser open from here too, and so does this tour.',
    command: 'palette',
  },
];
</script>

<script setup lang="ts">
import { computed, useId, useTemplateRef, watch } from 'vue';
import type { Feature } from '@apackdev/sdk/define';
import { untypedOpenSurface, useFeature, useShell } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import Kbd from '@apackdev/ui/design/Kbd';
import Popover from '@apackdev/ui/design/Popover';
import { openSurface } from '#generated/fe.ts';
import { ref as featureRef } from '#generated/ref.ts';

/**
 * Shows a new user around the app: a ring goes from one thing to the next, with a few words beside it. The app goes on
 * under it, so they can try what it is about, and leave whenever they like.
 */
const props = defineProps<{
  /** Which stop they are at, from 0 on */
  at: number;
}>();
const emit = defineEmits<{ go: [stop: number]; end: [] }>();

const id = useId();
const { shortcuts } = useFeature<Feature<object, object, object, object, undefined, object, WindowCommand>>('host/application');
const shell = useShell();
const from = shell.activeSurface.value.id;

const stop = computed(() => STOPS[props.at]!);
const isLast = computed(() => props.at === STOPS.length - 1);
const shortcut = computed(() => stop.value.command && shortcuts[stop.value.command]);

const spot = useTemplateRef('spot');
/** What the words stand beside: another object at each stop, by which they know that they have to move */
const beside = computed(() => ({
  about: stop.value.about,
  contextElement: spot.value ?? undefined,
  getBoundingClientRect: () => spot.value!.getBoundingClientRect(),
}));

watch(
  stop,
  (now) => {
    // It may have been shut
    if (now.in === 'chat') shell.showChat();
    if (now.opens) openSurface(now.opens);
  },
  { immediate: true },
);

/** To the next stop, and from the last back to where it began, unless they went somewhere else by themselves */
function goOn() {
  if (!isLast.value) return emit('go', props.at + 1);
  if (shell.activeSurface.value.id === featureRef('code')) untypedOpenSurface(from);
  emit('end');
}
</script>

<style scoped>
/* Around what the stop is about, wherever that is: the browser moves it along. With that out of sight, as a button the user
   has hidden is, the words stand in the middle of the window, and the ring is outside of it */
.spot {
  --else: 50%;
  position: fixed;
  inset: calc(anchor(top, var(--else)) - 6px) calc(anchor(right, var(--else)) - 6px) calc(anchor(bottom, var(--else)) - 6px)
    calc(anchor(left, var(--else)) - 6px);
  pointer-events: none;
}
.ring {
  --else: -20px;
  box-shadow: 0 0 0 4px rgb(var(--accent) / 0.3);
  transition: inset 400ms ease;
}
</style>
