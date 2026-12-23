<template>
  <DialogRoot :open="open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-dialog bg-[rgb(var(--shadow)/0.5)]" />
      <DialogContent
        v-bind="description ? $attrs : { ...$attrs, 'aria-describedby': undefined }"
        class="fixed left-1/2 top-1/2 z-dialog flex max-h-[85vh] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-line-strong bg-overlay text-base text-fg shadow-popover outline-none"
        :class="SIZES[size]"
        @open-auto-focus="focusFirstField"
        @escape-key-down="keepOpen"
        @pointer-down-outside="keepOpen"
      >
        <header class="flex shrink-0 items-start gap-3 px-5 pt-4">
          <div class="min-w-0 flex-1">
            <DialogTitle class="break-words text-lg font-semibold">{{ title }}</DialogTitle>
            <DialogDescription v-if="description" class="mt-1 whitespace-pre-line break-words text-sm text-fg-muted">
              {{ description }}
            </DialogDescription>
          </div>
          <IconButton v-if="dismissible" :icon="X" label="Close" size="sm" class="-mr-1.5 -mt-0.5" @click="close" />
        </header>

        <component :is="action ? 'form' : 'div'" class="flex min-h-0 flex-1 flex-col" @submit.prevent="submit">
          <div v-if="$slots.default" class="min-h-0 flex-1 overflow-y-auto px-5 pt-4 empty:hidden"><slot :close="close" /></div>
          <footer v-if="$slots.footer || action" class="flex shrink-0 items-center justify-end gap-2 px-5 py-4">
            <slot name="footer" :close="close">
              <!-- Enter does what was asked for, unless it can't be taken back -->
              <Button variant="ghost" :autofocus="danger" @click="close">Cancel</Button>
              <Button
                type="submit"
                variant="solid"
                :tone="danger ? 'danger' : 'accent'"
                :autofocus="!danger"
                :loading="busy"
                :disabled="actionDisabled"
              >
                {{ action }}
              </Button>
            </slot>
          </footer>
          <div v-else class="h-5 shrink-0" />
        </component>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<script setup lang="ts">
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui';
import { X } from 'lucide-vue-next';
import Button from './Button.vue';
import IconButton from './IconButton.vue';
import { focusFirstField } from './internal/first-field.ts';
import { useReportedOpen } from './internal/use-reported-open.ts';

defineOptions({ inheritAttrs: false });

const SIZES = { sm: 'w-[400px]', md: 'w-[520px]', lg: 'w-[760px]', full: 'h-[85vh] w-[90vw]' };

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    /** What it is about, in a sentence or two under the title */
    description?: string;
    size?: keyof typeof SIZES;
    /** What its button does, such as `Delete`. With it the body is a form: the button, and Enter in a field, `submit` it */
    action?: string;
    /** The action can't be taken back */
    danger?: boolean;
    /** The action is under way */
    busy?: boolean;
    actionDisabled?: boolean;
    /** Whether Escape, a press beside it and a cross close it */
    dismissible?: boolean;
  }>(),
  { size: 'md', dismissible: true },
);

const emit = defineEmits<{ 'update:open': [open: boolean]; submit: [] }>();

defineSlots<{
  default?(scope: { close: () => void }): unknown;
  /** In place of the action and its Cancel */
  footer?(scope: { close: () => void }): unknown;
}>();

const close = () => emit('update:open', false);

function submit() {
  if (props.action && !props.busy && !props.actionDisabled) emit('submit');
}

function keepOpen(event: Event) {
  if (!props.dismissible) event.preventDefault();
}

useReportedOpen(() => props.open);
</script>
