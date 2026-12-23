<template>
  <DialogRoot v-model:open="isOpen">
    <DialogPortal>
      <DialogOverlay class="lightbox-overlay" />
      <DialogContent class="lightbox-content" aria-describedby="" @interact-outside="onInteractOutside">
        <DialogTitle class="sr-only">Image preview</DialogTitle>

        <div class="lightbox-image-wrapper">
          <button
            type="button"
            class="block cursor-default rounded-lg"
            aria-label="Image actions"
            aria-haspopup="menu"
            :aria-expanded="showMenu"
            @click="handlePress"
            @contextmenu.prevent="handleContextMenu"
          >
            <img :src="imageSrc" alt="" class="max-w-[90vw] max-h-[90vh] min-w-[120px] min-h-[120px] object-contain rounded-lg" />
          </button>

          <button type="button" class="lightbox-close" aria-label="Close image preview" @click="isOpen = false">
            <X :size="18" />
          </button>
        </div>

        <!-- Inside the dialog, which keeps the focus from leaving it -->
        <div
          v-if="showMenu"
          :ref="(el) => (menuRef = el as HTMLDivElement | null)"
          role="menu"
          aria-label="Image actions"
          class="pointer-events-auto fixed z-[10003] bg-neutral-800 border border-neutral-700 rounded-md shadow-lg py-1 min-w-[140px]"
          :style="{ left: `${menuPos.x}px`, top: `${menuPos.y}px` }"
        >
          <button
            v-for="item in contextMenuItems"
            :key="item.label"
            type="button"
            role="menuitem"
            class="w-full flex items-center gap-2 text-left px-3 py-1.5 text-sm hover:bg-neutral-700 transition-colors"
            :class="item.class"
            @click="
              item.action();
              showMenu = false;
            "
          >
            <component :is="item.icon" :size="14" class="shrink-0" :class="item.iconClass || 'text-neutral-500'" />
            {{ item.label }}
          </button>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle } from 'reka-ui';
import { X, Copy, Download, ExternalLink } from 'lucide-vue-next';
import { useContextMenu, type MenuItem } from '../composables/useContextMenu.ts';

const props = defineProps<{
  modelValue: boolean;
  imageSrc: string;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
}>();

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
});

const { showMenu, menuRef, menuPos, open } = useContextMenu();

function handleContextMenu(e: MouseEvent) {
  open(e, contextMenuItems.value.length);
}

// The keyboard's way to the menu a right click opens. A click with the mouse, which counts its presses, does nothing
function handlePress(e: MouseEvent) {
  if (e.detail > 0) return;
  const { left, top, width, height } = (e.currentTarget as HTMLElement).getBoundingClientRect();
  handleContextMenu(new MouseEvent('contextmenu', { clientX: left + width / 2, clientY: top + height / 2 }));
}

function onInteractOutside(event: Event) {
  if (showMenu.value) {
    event.preventDefault();
  }
}

const contextMenuItems = computed<MenuItem[]>(() => [
  {
    label: 'Copy image',
    icon: Copy,
    class: 'text-neutral-200',
    action: async () => {
      try {
        const response = await fetch(props.imageSrc);
        const blob = await response.blob();
        await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      } catch (error) {
        console.error('Failed to copy image:', error);
      }
    },
  },
  {
    label: 'Download image',
    icon: Download,
    class: 'text-neutral-200',
    action: () => {
      const a = document.createElement('a');
      a.href = props.imageSrc;
      a.download = 'image.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    },
  },
  {
    label: 'Open in default app',
    icon: ExternalLink,
    class: 'text-neutral-200',
    action: async () => {
      try {
        await window.electronAPI?.shell?.openExternal(props.imageSrc);
      } catch (error) {
        console.error('Failed to open image externally:', error);
      }
    },
  },
]);
</script>

<style scoped>
.lightbox-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.8);
  z-index: 10000;
  animation: overlayShow 150ms cubic-bezier(0.16, 1, 0.3, 1);
}

/* Centred by its margins: a transform would make the menu's fixed position relative to it rather than the window */
.lightbox-content {
  position: fixed;
  inset: 0;
  margin: auto;
  width: fit-content;
  height: fit-content;
  z-index: 10001;
  display: flex;
  align-items: center;
  justify-content: center;
  outline: none;
  animation: contentShow 150ms cubic-bezier(0.16, 1, 0.3, 1);
}

.lightbox-image-wrapper {
  position: relative;
  display: inline-block;
}

.lightbox-close {
  position: absolute;
  top: -12px;
  right: -12px;
  z-index: 10002;
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.7);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 50%;
  color: #e0e0e0;
  cursor: pointer;
  pointer-events: auto;
  transition: all 0.2s;
}

.lightbox-close:hover {
  background: rgba(0, 0, 0, 0.9);
  border-color: rgba(255, 255, 255, 0.3);
  color: #fff;
}

@keyframes overlayShow {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes contentShow {
  from {
    opacity: 0;
    transform: translateY(2%) scale(0.96);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
</style>
