<template>
  <div class="group relative shrink-0">
    <Tooltip :text="name" repeats>
      <!-- eslint-disable-next-line vue/no-restricted-html-elements -- the picture itself is the button -->
      <button type="button" class="block rounded-lg" @click="emit('click')">
        <img :src="src" :alt="name" class="h-20 w-20 rounded-lg border border-line object-cover transition-opacity hover:opacity-80" />
      </button>
    </Tooltip>
    <p
      class="pointer-events-none absolute inset-x-0 bottom-0 truncate rounded-b-lg bg-gradient-to-t from-sunken from-40% to-transparent px-1.5 py-0.5 text-center text-xs text-fg-muted"
      aria-hidden="true"
    >
      {{ name.replace(/\.[^.]+$/, '') }}
    </p>
    <RemoveAttachment v-if="removable" :name="name" @click="emit('remove')" />
  </div>
</template>

<script setup lang="ts">
import Tooltip from '@apackdev/ui/design/Tooltip';
import RemoveAttachment from './RemoveAttachment.vue';

/** An image of a message, small. A press shows all of it */
defineProps<{ src: string; name: string; removable?: boolean }>();

const emit = defineEmits<{ click: []; remove: [] }>();
</script>
