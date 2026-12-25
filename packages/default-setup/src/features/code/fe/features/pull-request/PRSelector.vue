<template>
  <Popover label="Pull requests" content-class="w-80">
    <template #trigger>
      <Button
        variant="outline"
        size="sm"
        :icon="GitPullRequest"
        class="min-w-0 flex-1 !shrink !justify-start"
        :aria-label="pr ? `Pull request: ${named}` : undefined"
      >
        <span class="min-w-0 flex-1 truncate text-left">{{ pr ? named : 'Choose a pull request…' }}</span>
        <PRState v-if="pr && !isPlainlyOpen(pr)" :pr="pr" />
        <ChevronDown :size="12" class="shrink-0 text-fg-subtle" aria-hidden="true" />
      </Button>
    </template>
    <template #default="{ close }">
      <PRList @pick="(number) => close(() => send({ type: 'pr.SELECT', number }))" />
    </template>
  </Popover>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ChevronDown, GitPullRequest } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import Popover from '@apackdev/ui/design/Popover';
import PRList, { isPlainlyOpen } from './PRList.vue';
import PRState from './PRState.vue';
import { usePullRequest } from './usePullRequest.ts';

/** The pull request shown, and the list to pick another from */
const { pr, send } = usePullRequest();
const named = computed(() => pr.value && `#${pr.value.number} ${pr.value.title}`);
</script>
