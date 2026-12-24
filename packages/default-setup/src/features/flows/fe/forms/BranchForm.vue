<template>
  <ReorderList :items="lines" :name-of="({ branch }, index) => branchName(branch, index)" class="gap-3" @reorder="reorder">
    <template #default="{ item: { branch }, index, handle }">
      <section :aria-label="branchName(branch, index)" class="flex min-w-0 flex-col gap-2 rounded-lg border border-line p-2.5">
        <div class="flex items-center gap-1">
          <ReorderHandle v-if="lines.length > 1" v-bind="handle" />
          <TextField
            bare
            class="min-w-0 flex-1 text-sm font-medium"
            :label="`Branch ${index + 1} name`"
            hide-label
            :placeholder="branchName({}, index)"
            :model-value="branch.label ?? ''"
            @update:model-value="write(index, { label: $event || undefined }, 'label')"
          />
          <IconButton :icon="Trash2" :label="`Delete ${branchName(branch, index)}`" size="sm" @click="drop(index)" />
        </div>
        <ConditionForm :when="branch.when" :name="branchName(branch, index)" @change="(when, of) => write(index, { when }, of)" />
      </section>
    </template>
  </ReorderList>
  <Button size="sm" :icon="Plus" class="self-start" @click="add">Add branch</Button>
  <Switch
    label="Add an “Otherwise” branch"
    hint="Its steps run when no other branch is taken. Without it, the flow continues with the next step"
    :model-value="step.else !== undefined"
    @update:model-value="patch(step.id, { else: $event ? [] : undefined, elseLabel: undefined })"
  />
  <TextField
    v-if="step.else"
    label="Name of that branch"
    :placeholder="elseName({})"
    :model-value="step.elseLabel ?? ''"
    @update:model-value="patch(step.id, { elseLabel: $event || undefined }, 'else')"
  />
</template>

<script setup lang="ts">
import { shallowRef, watch } from 'vue';
import type { BranchStep, FlowBranch } from '@apackdev/sdk/define';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import ReorderHandle from '@apackdev/ui/design/ReorderHandle';
import ReorderList from '@apackdev/ui/design/ReorderList';
import Switch from '@apackdev/ui/design/Switch';
import TextField from '@apackdev/ui/design/TextField';
import { Plus, Trash2 } from 'lucide-vue-next';
import { branchName, elseName } from '../../model/document.ts';
import { patchBranch } from '../../model/edits.ts';
import { NEW_COMPARISON } from '../editor/step-options.ts';
import { useEditor } from '../editor/use-editor.ts';
import ConditionForm from './ConditionForm.vue';

/** The branches of a step, tried from the top, each with when it is taken. Its steps are written in the flow */
const props = defineProps<{ step: BranchStep }>();

const { document, edit, patch } = useEditor();

/** A branch's place in the list, which stays the one it is whatever is written in it */
interface Line {
  branch: FlowBranch;
}
const lines = shallowRef<Line[]>([]);
watch(
  () => props.step.branches,
  (branches) => {
    lines.value = branches.map((branch, index) => Object.assign(lines.value[index] ?? {}, { branch }));
  },
  { immediate: true },
);

const put = (branches: FlowBranch[]) => patch(props.step.id, { branches });
function reorder(next: Line[]) {
  lines.value = next;
  put(next.map(({ branch }) => branch));
}
const write = (index: number, changes: Partial<FlowBranch>, of?: string) =>
  edit(patchBranch(document.value, props.step.id, index, changes), of && `${props.step.id} ${index} ${of}`);
const add = () => put([...props.step.branches, { when: { all: [NEW_COMPARISON] }, steps: [] }]);
const drop = (index: number) => put(props.step.branches.toSpliced(index, 1));
</script>
