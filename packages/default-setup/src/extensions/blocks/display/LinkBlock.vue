<template>
  <div class="link-block mt-2 pt-2 border-t border-neutral-700">
    <div class="flex items-center gap-4 flex-wrap">
      <button
        v-for="(link, index) in links"
        :key="index"
        @click="handleLinkClick(link)"
        class="flex items-center gap-1.5 text-sm text-primary-400 hover:text-primary-400 transition-colors"
      >
        <component :is="getLinkIcon(link)" class="w-4 h-4" />
        <span>{{ link.label }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ExternalLink, FileText, MessageSquare, Settings, Link as LinkIcon } from 'lucide-vue-next';
import type { Component } from 'vue';
import { untypedOpenSurface, type SurfaceEvent } from '@apackdev/sdk/fe';

export type SupportedLinkIcon = 'external-link' | 'file-text' | 'message-square' | 'settings' | 'link';

/** Opens `data.url` outside the app */
interface ExternalLink {
  target: 'external';
  data: { url: string };
}

/** Opens the surface whose ref is `target`, and hands it `data` */
interface SurfaceLink {
  target: string;
  data?: SurfaceEvent;
}

export interface Link {
  label: string;
  event: ExternalLink | SurfaceLink;
  icon?: SupportedLinkIcon;
}

interface Props {
  links: Link[];
}

defineProps<Props>();

const opensOutside = (event: Link['event']): event is ExternalLink => event.target === 'external';

const handleLinkClick = ({ event }: Link) => {
  if (opensOutside(event)) {
    window.open(event.data.url, '_blank');
  } else {
    // A link's target is data, so it's checked when the link opens: a registered surface's `<packId>/<featureId>`
    untypedOpenSurface(event.target, event.data);
  }
};

const iconMap: Record<SupportedLinkIcon, Component> = {
  'external-link': ExternalLink,
  'file-text': FileText,
  'message-square': MessageSquare,
  'settings': Settings,
  'link': LinkIcon,
};

const getLinkIcon = (link: Link): Component => {
  if (link.icon) {
    return iconMap[link.icon];
  }
  return LinkIcon;
};
</script>
