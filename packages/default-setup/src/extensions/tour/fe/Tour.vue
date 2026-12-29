<template>
  <Teleport to="body">
    <!-- It lies over the app, so that a press only pauses. What is open below doesn't hear of one, and keeps the focus -->
    <div
      v-if="stage !== 'over'"
      class="pointer-events-auto fixed inset-0 z-toast"
      role="presentation"
      @pointerdown.stop
      @mousedown.stop.prevent
      @focusin.stop
      @contextmenu.stop.prevent
      @wheel.stop.prevent
      @click="stage === 'moving' && clock.toggle()"
    >
      <div
        class="absolute rounded-xl border-[3px] border-current text-accent ring-4 ring-accent/30 transition-opacity duration-[450ms]"
        :class="!isRinged && 'opacity-0'"
        :style="pixels(sight.subject)"
      />

      <section
        ref="card"
        aria-label="Tour"
        :role="isAsking ? 'dialog' : 'region'"
        class="absolute flex flex-col gap-2 rounded-xl bg-accent text-fg-on-accent shadow-popover ring-1 ring-fg-on-accent/25 transition-[left,top] duration-[650ms] ease-in-out"
        :class="isAsking ? 'w-[560px] p-8 pb-6' : 'w-[350px] p-4'"
        :style="isAsking ? { left: 'calc(50% - 280px)', top: '25%' } : pixels(spot)"
        @click.stop
      >
        <IconButton
          class="!absolute right-2 top-2"
          :icon="X"
          label="Close the tour"
          side="left"
          tone="on-accent"
          :tabindex="isAsking ? undefined : -1"
          @click="leave"
        />
        <div aria-live="polite" class="flex flex-col gap-2">
          <p v-if="!isAsking" class="text-sm">{{ caption.chapter }}</p>
          <h2 class="font-semibold" :class="isAsking ? 'text-[25px]/8' : 'text-xl'">{{ caption.title }}</h2>
          <p v-if="caption.text" class="whitespace-pre-line text-lg">{{ caption.text }}</p>
        </div>
        <div class="mt-2 flex items-center justify-end gap-2">
          <template v-if="!isAsking">
            <!-- How long the caption stays, and nothing where it only says what is being done -->
            <div
              class="mr-2 h-1 flex-1 overflow-hidden rounded-full bg-fg-on-accent/25"
              :class="!caption.text && 'invisible'"
              aria-hidden="true"
            >
              <div ref="bar" class="h-full origin-left bg-fg-on-accent [scale:0_1]" />
            </div>
            <Button v-if="isPaused" variant="outline" tone="on-accent" tabindex="-1" @click="lookAround">Look around</Button>
            <Button variant="outline" tone="on-accent" tabindex="-1" @click="clock.toggle">{{ isPaused ? 'Go on' : 'Pause' }}</Button>
            <Button variant="solid" tone="on-accent" tabindex="-1" @click="clock.skip">Next</Button>
          </template>
          <Button v-else-if="stage === 'start'" ref="main" variant="solid" tone="on-accent" @click="drive">Start</Button>
          <template v-else>
            <Button variant="outline" tone="on-accent" @click="lookAround">Look around</Button>
            <Button ref="main" variant="solid" tone="on-accent" @click="leave">Go to my apack</Button>
          </template>
        </div>
      </section>

      <template v-if="stage === 'moving'">
        <div
          ref="ripple"
          class="absolute left-0 top-0 -ml-[22px] -mt-[22px] h-11 w-11 rounded-full border-[3px] border-current text-accent opacity-0"
          :style="{ translate: `${at.x}px ${at.y}px` }"
        />
        <svg
          ref="pointer"
          viewBox="0 0 24 24"
          class="absolute -left-1 -top-0.5 h-[30px] w-[30px] fill-fg-on-accent [filter:drop-shadow(0_2px_3px_rgb(var(--shadow)/0.6))] [stroke-width:1.4] [stroke:rgb(var(--shadow))]"
          :style="{ translate: `${at.x}px ${at.y}px` }"
          aria-hidden="true"
        >
          <path d="M4 2l15 11.5-7 .9 4 7.2-3 1.6-3.9-7.3L4 20.5z" />
        </svg>
      </template>
    </div>

    <!-- On the header, where nothing else is in the middle -->
    <aside
      v-else
      aria-label="Tour"
      class="window-no-drag fixed left-1/2 top-1 z-toast flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-lg bg-accent py-0.5 pl-3 pr-0.5 text-fg-on-accent"
    >
      This is the copy from the tour. Nothing in it is real.
      <Button variant="solid" tone="on-accent" @click="leave">Go to my apack</Button>
    </aside>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, useTemplateRef, watch, type ComponentPublicInstance } from 'vue';
import { createLogger } from '@apackdev/sdk/events';
import { useShell } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import { X } from 'lucide-vue-next';
import { createClock } from './clock.ts';
import { appears } from './find.ts';
import { createHand } from './hand.ts';
import { besides, useSight, type Look, type Spot } from './place.ts';
import { CHAPTERS, END, START, type Guide } from './walk.ts';

/**
 * Shows a person around: the app drives itself, and a card says what is seen. It is only drawn in the copy of the app that is
 * made for it (`AppEnvironment.isTour`), over work that is made up, so that it can press and write what it likes.
 */
const logger = createLogger('tour');
const shell = useShell();

/** Before it begins; while the app drives itself; once it is through; and when the person has the copy to themselves */
const stage = ref<'start' | 'moving' | 'end' | 'over'>('start');
/** The card waits for a press in the middle of the window, and nothing else can be used */
const isAsking = computed(() => stage.value === 'start' || stage.value === 'end');
const caption = shallowRef<{ title: string; text?: string; chapter?: string }>(START);

const over = new AbortController();
onScopeDispose(() => over.abort());
const clock = createClock(over.signal);
const { isPaused } = clock;

/** What is used or talked of now: the card goes beside it, and around what is talked of there is a ring */
const subject = shallowRef<Look>();
const isRinged = ref(false);
const sight = useSight(subject);
const hand = createHand({
  clock,
  over: over.signal,
  subject,
  pointer: useTemplateRef<Element>('pointer'),
  ripple: useTemplateRef<Element>('ripple'),
});
const { at } = hand;
const pixels = (at: Spot) => Object.fromEntries(Object.entries(at).map(([side, size]) => [side, `${size}px`]));

const card = useTemplateRef<HTMLElement>('card');
const spot = shallowRef<Spot>({ left: 0, top: 0 });
/** How far the card may be from what is used, and from what it talks of, which is looked at together with its words */
const NEAR = 540;
const NEAR_TO_TALK = 60;
watch(
  [caption, sight],
  ([said, seen]) => {
    if (!card.value || !said.chapter) return;
    const { offsetWidth: width, offsetHeight: height } = card.value;
    spot.value = besides(seen, { size: { width, height }, now: spot.value, near: said.text ? NEAR_TO_TALK : NEAR });
  },
  { flush: 'post' },
);

/** About as long as it takes to look at what is shown and to read what is said of it */
const readingTime = (text: string) => 2_000 + text.split(/\s+/).length * 200;
/** Until the pointer goes off to do what was said. The words stay while it does */
const BEGIN_MS = 500;
const bar = useTemplateRef<HTMLElement>('bar');

/** Plays the walk through the app. A chapter that can't be shown is passed over, and the next begins wherever that leaves it */
async function drive() {
  const { left, top } = card.value!.getBoundingClientRect();
  spot.value = { left, top };
  hand.takeOver(main.value!.$el as Element);
  stage.value = 'moving';
  await nextTick();
  for (const [index, { name, play }] of CHAPTERS.entries()) {
    const chapter = `${index + 1} of ${CHAPTERS.length} · ${name}`;
    const guide: Guide = {
      ...hand,
      see: (find) => appears(find, over.signal),
      async begin(title) {
        caption.value = { title, chapter };
        await clock.pass(BEGIN_MS);
      },
      async say({ title, text, about }) {
        await appears(about, over.signal);
        clock.slowDown();
        // What was pressed last has the focus, and shows whoever uses the keys a ring of its own and its tooltip
        (document.activeElement as HTMLElement | null)?.blur();
        caption.value = { title, text, chapter };
        subject.value = about;
        isRinged.value = true;
        await clock.pass(readingTime(text), { element: bar.value!, frames: [{ scale: '0 1' }, { scale: '1 1' }] });
        isRinged.value = false;
        // Whatever becomes of it now, the card stays where it was read until something else is used
        subject.value = undefined;
      },
    };
    try {
      await play(guide);
    } catch (error) {
      // The person looks around on their own
      if (over.signal.aborted) return;
      isRinged.value = false;
      logger.error(`"${name}" can't be shown: ${errorMessage(error)}`);
    }
  }
  caption.value = END;
  subject.value = undefined;
  stage.value = 'end';
}

function lookAround() {
  over.abort();
  subject.value = undefined;
  stage.value = 'over';
  shell.showChat();
}
const leave = () => window.electronAPI?.windowControls.close();

/** The person's own keys. While the app drives itself they work the card, and none of them reaches what it writes in */
function onKey(event: KeyboardEvent) {
  if (stage.value !== 'moving' || !event.isTrusted) return;
  event.stopImmediatePropagation();
  // Those of the menu and of the system do what they always do
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  if (event.type !== 'keydown' || event.repeat) return;
  if (event.key === ' ') clock.toggle();
  if (event.key === 'ArrowRight' || event.key === 'Enter') clock.skip();
  if (event.key === 'Escape') lookAround();
}
for (const type of ['keydown', 'keyup'] as const) {
  window.addEventListener(type, onKey, { capture: true });
  onScopeDispose(() => window.removeEventListener(type, onKey, { capture: true }));
}

const main = useTemplateRef<ComponentPublicInstance>('main');
/** Gives the keys to the card while it waits for a press, and to the app after that */
function giveKeys() {
  document.querySelector<HTMLElement>('#app')!.inert = isAsking.value;
  if (isAsking.value) (main.value!.$el as HTMLElement).focus();
}
onMounted(() => {
  document.title = 'apack tour';
  giveKeys();
});
watch(isAsking, giveKeys, { flush: 'post' });
</script>
