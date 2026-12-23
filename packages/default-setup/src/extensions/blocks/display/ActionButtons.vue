<template>
  <div class="flex items-center gap-2">
    <Button
      v-if="buttons.includes('submit')"
      @click="$emit('submit')"
      :disabled="submitDisabled || disabled"
      variant="solid"
      :tone="submitVariant === 'primary' ? 'accent' : submitVariant"
    >
      {{ submitLabel || 'Submit' }}
    </Button>

    <Button v-if="buttons.includes('cancel')" @click="$emit('cancel')">
      {{ cancelLabel || 'Cancel' }}
    </Button>
  </div>
</template>

<script setup lang="ts">
import Button from '@apackdev/ui/design/Button';

interface Props {
  buttons: ('submit' | 'cancel')[];
  submitDisabled?: boolean;
  disabled?: boolean;
  submitVariant?: 'primary' | 'success' | 'danger';
  submitLabel?: string;
  cancelLabel?: string;
}

interface Emits {
  (e: 'submit'): void;
  (e: 'cancel'): void;
}

withDefaults(defineProps<Props>(), {
  submitDisabled: false,
  disabled: false,
  submitVariant: 'primary',
});

defineEmits<Emits>();
</script>
