<template>
  <div class="space-y-2">
    <!-- All of it, however long: this is what is allowed or not -->
    <p
      v-if="request.about"
      class="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-sunken px-3 py-2 font-mono text-xs text-fg"
      >{{ request.about }}</p
    >
    <p v-if="request.reason" class="text-sm text-fg-muted">{{ request.reason }}</p>
    <ToolInputBlock v-if="writesText" :tool-name="request.tool" :input="request.input" />
    <div v-if="fields > 0" class="overflow-hidden rounded-lg border border-line bg-surface">
      <Disclosure :label="`Everything passed to ${request.tool} (${formatCount(fields, 'field')})`">
        <pre class="max-h-60 overflow-auto whitespace-pre-wrap break-words border-t border-line bg-sunken p-3 font-mono text-xs text-fg">{{
          JSON.stringify(request.input, null, 2)
        }}</pre>
      </Disclosure>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Disclosure from '@apackdev/ui/design/Disclosure';
import { formatCount } from '@apackdev/ui/format';
import ToolInputBlock from '#extensions/blocks/display/ToolInputBlock.vue';
import type { PermissionRequest } from '#features/agents/be/types.ts';

/** What an agent wants to do, for the person to say whether it may. It stays once they have */
const { request } = defineProps<{ request: PermissionRequest }>();

const fields = computed(() => Object.keys(request.input ?? {}).length);
/** What it would write is seen without opening anything */
const writesText = computed(() => fields.value > 0 && ['Edit', 'Write'].includes(request.tool));
</script>
