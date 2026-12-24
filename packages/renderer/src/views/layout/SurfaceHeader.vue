<template>
  <!-- The window is moved by it, but not while a menu is open, which a press on it has to close -->
  <header
    class="flex h-header w-full shrink-0 items-center overflow-x-auto overflow-y-hidden border-b border-line bg-base px-3 scrollbar-none"
    :class="[headerClass, !isAnyMenuOpen && 'window-drag']"
    @wheel.prevent="($event.currentTarget as HTMLElement).scrollLeft += $event.deltaY"
  >
    <slot />
    <ContextMenu v-if="breadcrumbs.length > 0" label="Surface menu" :items="rows">
      <!-- It takes the wheel, which a place the window is moved by doesn't -->
      <nav aria-label="Breadcrumb" class="window-no-drag flex h-full min-w-max items-center gap-1 text-fg-muted">
        <Menu v-if="rows.length > 0" :items="rows">
          <IconButton :icon="EllipsisVertical" label="Surface menu" size="sm" side="bottom" />
        </Menu>
        <ol class="flex items-center gap-1">
          <li v-for="(crumb, index) in breadcrumbs" :key="index" class="flex items-center gap-1">
            <ChevronRight v-if="index > 0" :size="12" class="text-fg-subtle" aria-hidden="true" />
            <Button
              variant="link"
              class="text-xs font-semibold uppercase tracking-wider"
              :aria-current="index === breadcrumbs.length - 1 ? 'page' : undefined"
              @click="emit('crumbClick', crumb.target || '', crumb.info)"
            >
              {{ crumb.label }}
            </Button>
          </li>
        </ol>
      </nav>
    </ContextMenu>
  </header>
</template>

<script lang="ts">
/** A row of the menu: the surface's, or the window's own with the keys that do the same */
export type HeaderMenuItem = ContextMenuItem & { shortcut?: Shortcut };
</script>

<script setup lang="ts">
// The strip along the top of a window: where in its surface it is, and what the surface offers
import { computed } from 'vue';
import { ChevronRight, EllipsisVertical } from 'lucide-vue-next';
import type { BreadcrumbItem } from '@apackdev/host/fe';
import { confirm, isAnyMenuOpen, type ContextMenuItem } from '@apackdev/sdk/fe';
import type { Shortcut } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';

const props = withDefaults(
  defineProps<{
    breadcrumbs?: readonly BreadcrumbItem[];
    menuItems?: readonly HeaderMenuItem[];
    /** Classes the surface asks for */
    headerClass?: string;
  }>(),
  { breadcrumbs: () => [], menuItems: () => [], headerClass: undefined },
);
const emit = defineEmits<{
  crumbClick: [target: string, info?: unknown];
  /** What was chosen in the menu, once it was agreed to where it asks */
  menuAction: [event: ContextMenuItem['event']];
}>();

defineSlots<{ /** Before the breadcrumbs */ default?(): unknown }>();

const rows = computed(() => props.menuItems.flatMap(rowOf));

function rowOf({ label, icon, shortcut, isActive, separator, confirm: asks, event }: HeaderMenuItem): MenuItem[] {
  const row: MenuItem = {
    label,
    icon,
    shortcut,
    checked: isActive,
    danger: asks !== undefined,
    async run() {
      if (asks !== undefined && !(await confirm({ title: asks, action: label, danger: true }))) return;
      emit('menuAction', event);
    },
  };
  return separator ? [{ separator: true }, row] : [row];
}
</script>
