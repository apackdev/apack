<template>
  <div class="pointer-events-none absolute bottom-4 right-4 z-toast" aria-live="polite">
    <TransitionGroup name="toast">
      <div
        v-for="notification in notifications"
        :key="notification.id"
        class="pointer-events-auto mb-2 flex max-w-sm items-start gap-2.5 rounded-lg border border-line-strong bg-overlay py-2.5 pl-3 pr-2 text-fg shadow-popover"
      >
        <component :is="ICONS[notification.type]" :size="16" class="mt-px shrink-0" :class="COLORS[notification.type]" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="break-words text-sm font-medium">{{ notification.message }}</p>
          <p v-if="notification.description" class="mt-0.5 whitespace-pre-line break-words text-xs text-fg-muted">{{
            notification.description
          }}</p>
        </div>
        <IconButton :icon="X" label="Dismiss notification" size="sm" class="-mt-0.5" @click="removeNotification(notification.id)" />
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-vue-next';
import IconButton from './IconButton.vue';

export interface Toast {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
  description?: string;
  duration?: number;
}

const notifications = ref<Toast[]>([]);

const ICONS = { success: CircleCheck, error: CircleAlert, info: Info };
const COLORS = { success: 'text-success', error: 'text-danger', info: 'text-info' };

// Counts the toasts shown, for a key each: several shown in one turn are still told apart
let shown = 0;

const removeNotification = (id: string) => {
  const index = notifications.value.findIndex((n) => n.id === id);
  if (index > -1) {
    notifications.value.splice(index, 1);
  }
};

const show = (toast: Omit<Toast, 'id'>) => {
  const id = String(++shown);
  const notification: Toast = {
    id,
    duration: 4000,
    ...toast,
  };

  notifications.value.push(notification);

  if (notification.duration && notification.duration > 0) {
    setTimeout(() => {
      removeNotification(id);
    }, notification.duration);
  }

  return id;
};

// Expose methods for external use
defineExpose({
  show,
  success: (message: string, description?: string) => show({ type: 'success', message, description }),
  error: (message: string, description?: string) => show({ type: 'error', message, description }),
  info: (message: string, description?: string) => show({ type: 'info', message, description }),
});
</script>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 180ms ease,
    transform 180ms ease;
}

.toast-enter-from {
  opacity: 0;
  transform: translateY(0.5rem);
}

.toast-leave-to {
  opacity: 0;
  transform: translateY(0.5rem);
}

@media (prefers-reduced-motion: reduce) {
  .toast-enter-active,
  .toast-leave-active {
    transition: none;
  }
}
</style>
