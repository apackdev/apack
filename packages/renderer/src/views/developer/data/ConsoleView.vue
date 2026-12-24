<template>
  <div role="presentation" class="flex h-full min-h-0 flex-col" @keydown.capture="onKey">
    <div class="flex h-9 shrink-0 items-center gap-1 border-b border-line px-2">
      <Button v-if="isRunning && kind === 'query'" variant="solid" size="sm" :icon="Square" @click="stop">Stop</Button>
      <!-- A transaction goes on to its end: stopped halfway, nobody could tell what it wrote -->
      <Button v-else variant="solid" tone="accent" size="sm" :icon="Play" :loading="isRunning" :disabled="!code?.trim()" @click="start()">
        {{ isRunning ? 'Running…' : 'Run' }}
      </Button>
      <Kbd v-if="!isRunning" shortcut="cmd+enter" class="mr-1" />
      <CodeShelf :saved="saved.filter((query) => query.kind === kind)" :examples="examples" @choose="put" @delete="deleteSaved" />
      <Button variant="ghost" size="sm" :icon="Save" :disabled="!code?.trim()" @click="save">Save…</Button>
      <Button variant="ghost" size="sm" :icon="Eraser" :disabled="!code" @click="put('')">Clear</Button>
      <span class="flex-1" />
      <Button variant="ghost" size="sm" :icon="Sparkles" :aria-expanded="isAsking" @click="isAsking = !isAsking">Ask an agent</Button>
    </div>

    <form v-if="isAsking" class="flex shrink-0 items-start gap-2 border-b border-line p-2" @submit.prevent="write">
      <TextArea
        ref="field"
        v-model="words"
        class="flex-1"
        :label="ASKED[kind]"
        hide-label
        :rows="1"
        :max-rows="6"
        :placeholder="ASKED[kind]"
        :hint="isWriting ? 'An agent is writing the code…' : 'An agent writes the code. You check it and run it.'"
        :error="problem"
        @keydown="onWordsKey"
      />
      <Button v-if="isWriting" type="button" :icon="Square" @click="stopWriting">Stop</Button>
      <Button v-else type="submit" :disabled="!words.trim()">Write code</Button>
    </form>

    <!-- Where there is less room than the two of them have, the editor gives up its own first, down to the least it can do with -->
    <div ref="slot" class="min-h-[100px] shrink-[1000]" :style="{ flexBasis: `${height}px` }">
      <CodeEditor
        :value="code ?? ''"
        language="javascript"
        :libs="hasTypes ? libs : undefined"
        :readonly="isWriting"
        :label="kind === 'query' ? 'Query' : 'Transaction'"
        @update:value="code = $event"
        @save="save"
      />
    </div>
    <PanelResizer orientation="vertical" subtle label="Resize the editor" @resize="height = slot!.offsetHeight + $event" />
    <CodeResult
      class="shrink grow basis-36 overflow-auto border-t border-line"
      :kind="kind"
      :last="last"
      :is-type="isType"
      @follow="emit('follow', $event)"
      @delete="remove"
      @run-unlimited="runUnlimited"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { Eraser, Play, Save, Sparkles, Square } from 'lucide-vue-next';
import { examplesOf, firstCode, HOST, type DataCatalog, type DeveloperFeature, type SavedQuery } from '@apackdev/host/fe';
import { ask, confirm, notify, useDslDeclarations, useFeature } from '@apackdev/sdk/fe';
import { shortcutOf } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import CodeEditor from '@apackdev/ui/design/CodeEditor';
import Kbd from '@apackdev/ui/design/Kbd';
import TextArea from '@apackdev/ui/design/TextArea';
import PanelResizer from '@apackdev/ui/layout/panel-resizer';
import { useDslLibs } from '@apackdev/ui/monaco/scripts';
import { usePanelSize } from '../panel-size.ts';
import CodeResult from './CodeResult.vue';
import CodeShelf from './CodeShelf.vue';
import { useConsole, type CodeKind } from './console.ts';
import { useRowActions } from './row-actions.ts';

/** The console for one kind of code. The other kind is another of these */
const props = defineProps<{
  kind: CodeKind;
  catalog: DataCatalog;
  saved: readonly SavedQuery[];
  isType: (name: string) => boolean;
}>();

const emit = defineEmits<{ /** A row was asked for, by its id */ follow: [id: string] }>();

const { run } = useFeature<DeveloperFeature>(HOST.developer);
const { code, put, last, isRunning, start, stop, forget, words, isWriting, write, stopWriting, problem } = useConsole(props.kind);
if (code.value === undefined) put(firstCode(props.kind, props.catalog));

const examples = computed(() => examplesOf(props.kind, props.catalog));
const { remove } = useRowActions(forget);

const ASKED: Record<CodeKind, string> = {
  query: 'Describe what you want to see',
  transaction: 'Describe what you want to change',
};

/** What the code may name is declared by a pack, when one does */
const libs = useDslLibs('database');
const declarations = useDslDeclarations();
const hasTypes = computed(() => declarations.value.some(({ type }) => type === 'database'));

const slot = useTemplateRef<HTMLElement>('slot');
/** How high the editor was made. It is lower than that where there is too little room */
const height = usePanelSize('console', { initial: 260, min: 100, max: 1_200 });

function onKey(event: KeyboardEvent) {
  if (shortcutOf(event) !== 'cmd+enter' && event.key !== 'F5') return;
  event.preventDefault();
  event.stopPropagation();
  void start();
}

async function runUnlimited() {
  const isSure = await confirm({
    title: 'Run the query without a time limit?',
    text: 'Everything else in apack waits until the query is done. The only way to stop it is to quit apack.',
    action: 'Run',
  });
  if (isSure) await start({ isUnlimited: true });
}

async function save() {
  const text = code.value;
  if (!text?.trim()) return;
  const name = await ask({ title: `Save ${props.kind}`, label: 'Name', action: 'Save' });
  if (name === undefined) return;
  const held = props.saved.find((query) => query.kind === props.kind && query.name === name);
  if (held && held.code !== text) {
    const isSure = await confirm({
      title: `Replace “${name}”?`,
      text: `This name is already used for another saved ${props.kind}.`,
      action: 'Replace',
    });
    if (!isSure) return;
  }
  const outcome = await run.saveQuery({ kind: props.kind, name, code: text });
  if (outcome.ok) notify({ kind: 'success', title: `Saved as “${name}”` });
  else notify({ kind: 'error', title: `Couldn't save the ${props.kind}`, text: outcome.failure.message });
}

async function deleteSaved({ id, name }: SavedQuery) {
  if (!(await confirm({ title: `Delete “${name}”?`, action: 'Delete', danger: true }))) return;
  const outcome = await run.deleteRow({ id });
  if (!outcome.ok) notify({ kind: 'error', title: `Couldn't delete “${name}”`, text: outcome.failure.message });
}

const isAsking = ref(words.value !== '');
const field = useTemplateRef('field');
watch(isAsking, async (now) => {
  await nextTick();
  if (now) field.value?.focus();
});

function onWordsKey(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (event.key === 'Escape') isAsking.value = false;
  else if (event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey) void write();
  else return;
  event.preventDefault();
  event.stopPropagation();
}
</script>
