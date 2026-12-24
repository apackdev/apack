<template>
  <Dialog
    role="alertdialog"
    title="Paste this text?"
    :description="`This text has ${formatCount(lineCount, 'line')}, and commands in it will run as soon as you paste it.`"
    action="Paste"
    danger
    :open="asked !== null"
    @submit="answer(true)"
    @update:open="answer(false)"
    @close-auto-focus.prevent="emit('closed')"
  >
    <!-- All of it: the line that does the damage need not be among the first -->
    <pre class="whitespace-pre-wrap break-all rounded-md bg-sunken p-2 font-mono text-xs">{{ written }}</pre>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef } from 'vue';
import Dialog from '@apackdev/ui/design/Dialog';
import { formatCount } from '@apackdev/ui/format';

/** Asks whether a text is to be pasted that could run a command, and shows it: what makes it dangerous is what is in it */
const emit = defineEmits<{ /** It has gone, and nothing has the keys */ closed: [] }>();

const asked = shallowRef<{ text: string; answer: (isToBePasted: boolean) => void } | null>(null);

const lines = computed(() => asked.value?.text.split(/\r\n|\r|\n/) ?? []);
/** As somebody counts them: the end of the last one doesn't begin another */
const lineCount = computed(() => lines.value.length - (lines.value.at(-1) === '' ? 1 : 0));

// oxlint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;
/** With each control character as the symbol that names it, so that one which hides something is seen. Tabs stay */
const written = computed(() =>
  lines.value
    .join('\n')
    .replace(CONTROL_CHARACTERS, (character) => String.fromCodePoint(0x2400 + character.codePointAt(0)!))
    .replaceAll('\u007f', '\u2421'),
);

function answer(isToBePasted: boolean) {
  asked.value?.answer(isToBePasted);
  asked.value = null;
}
// Nobody is left to say yes
onBeforeUnmount(() => answer(false));

defineExpose({
  /** Asks about a text, and answers what the person said. Another question that is still open is answered with no */
  ask(text: string): Promise<boolean> {
    answer(false);
    return new Promise((resolve) => {
      asked.value = { text, answer: resolve };
    });
  },
});
</script>
