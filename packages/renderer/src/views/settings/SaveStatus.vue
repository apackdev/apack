<template>
  <!-- It is there before it has anything to say, so that a screen reader says what comes into it -->
  <p role="status" class="text-xs" :class="status === 'refused' ? 'text-danger' : 'text-success'">
    {{ status === 'refused' ? problems.join('; ') : status === 'saved' ? 'Saved' : '' }}
  </p>
</template>

<script setup lang="ts">
import type { SettingsSaveStatus } from '@apackdev/sdk/fe';

/** Whether the last change was stored, or why it wasn't */
defineProps<SettingsSaveStatus>();
</script>
