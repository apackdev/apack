<template>
  <section :aria-labelledby="id">
    <div class="flex items-center gap-1">
      <h3 :id="id" class="min-w-0 flex-1 truncate text-xs font-medium text-fg-muted">{{ label }}</h3>
      <IconButton :icon="Braces" :label="`${label}: edit as JSON`" size="sm" @click="isJson = true" />
      <IconButton v-if="isList" :icon="Plus" :label="`${label}: add one`" size="sm" @click="add" />
    </div>
    <p class="text-xs text-fg-subtle">{{ isList ? hint : 'It is described as JSON.' }}</p>
    <ReorderList
      v-if="isList && lines.length > 0"
      :items="lines"
      :name-of="({ param }) => param.name"
      class="mt-1.5 divide-y divide-line rounded-md border border-line"
      @reorder="set"
    >
      <template #default="{ item: line, handle }">
        <Disclosure :label="line.param.name" :open="line === opened" @update:open="opened = $event ? line : undefined">
          <template #about>
            <span class="truncate">{{ PARAM_KINDS[line.param.kind].label }}</span>
            <span v-if="!line.param.isRequired" class="shrink-0 text-fg-subtle">{{ isAnswer ? 'not always' : 'optional' }}</span>
          </template>
          <template #beside>
            <ReorderHandle v-bind="handle" />
            <IconButton :icon="X" :label="`Remove ${line.param.name}`" size="sm" @click="remove(line)" />
          </template>
          <ScriptParam
            :param="line.param"
            :others="lines.filter((other) => other !== line).map((other) => other.param.name)"
            :is-answer="isAnswer"
            :is-new="line === added"
            @change="write(line, $event)"
          />
        </Disclosure>
      </template>
    </ReorderList>
    <JsonDialog
      v-model:open="isJson"
      :title="label"
      description="A JSON Schema of an object, whose properties are its parts."
      :value="schema"
      action="Use it"
      :problem-with="problemWith"
      @take="schema = $event as ParamsSchema"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, useId, watch } from 'vue';
import type { ParamsSchema } from '@apackdev/sdk/define';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import Disclosure from '@apackdev/ui/design/Disclosure';
import IconButton from '@apackdev/ui/design/IconButton';
import ReorderHandle from '@apackdev/ui/design/ReorderHandle';
import ReorderList from '@apackdev/ui/design/ReorderList';
import { Braces, Plus, X } from 'lucide-vue-next';
import { PARAM_KINDS, paramsOf, schemaOf, withKind, type Param } from '../model/params.ts';
import { paramsAt } from '../model/transfer.ts';
import JsonDialog from '../shared/JsonDialog.vue';
import ScriptParam from './ScriptParam.vue';

/** What a script takes, or the parts of what it answers: a line each, in the order a form asks for them */
defineProps<{ label: string; hint: string; isAnswer?: boolean }>();
const schema = defineModel<ParamsSchema>({ required: true });

const id = useId();

/** A line, which stays the one it is whatever is written in it */
type Line = { param: Param };
const lines = shallowRef<Line[]>([]);
/** Whether it is an object whose parts are named, which is all that a list can show */
const isList = computed(() => schema.value.type === 'object' && schema.value.properties !== undefined);
watch(
  schema,
  () => {
    lines.value = (isList.value ? paramsOf(schema.value) : []).map((param, index) => Object.assign(lines.value[index] ?? {}, { param }));
  },
  { immediate: true },
);

const opened = shallowRef<Line>();
const added = shallowRef<Line>();

function set(next: Line[]) {
  lines.value = next;
  const kept = Object.entries(schema.value).filter(([key]) => key !== 'required');
  schema.value = { ...Object.fromEntries(kept), ...schemaOf(next.map(({ param }) => param)) };
}

function write(line: Line, param: Param) {
  line.param = param;
  set([...lines.value]);
}

function add() {
  const taken = new Set(lines.value.map(({ param }) => param.name));
  let name = 'value';
  for (let nth = 2; taken.has(name); nth++) name = `value${nth}`;
  const line: Line = { param: withKind({ name, kind: 'text', isRequired: true, schema: {} }, 'text') };
  added.value = opened.value = line;
  set([...lines.value, line]);
}

const remove = (line: Line) => set(lines.value.filter((other) => other !== line));

const isJson = ref(false);
function problemWith(value: unknown): string | undefined {
  try {
    paramsAt(value, 'It');
    return undefined;
  } catch (error) {
    return errorMessage(error);
  }
}
</script>
