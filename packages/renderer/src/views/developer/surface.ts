import { defineAsyncComponent } from 'vue';
import { HOST, hostSurfaceDeclarations } from '@apackdev/host/fe';
import { pageSurface, type SurfaceDefinition } from '@apackdev/sdk/fe';
import { Database } from 'lucide-vue-next';

const { label, isPinned } = hostSurfaceDeclarations.developer;

/** The Developer page. What it is made of, an editor among it, is loaded once somebody opens it */
export const developerSurface: SurfaceDefinition = {
  label,
  isPinned,
  icon: Database,
  ...pageSurface({ ref: HOST.developer, label, page: defineAsyncComponent(() => import('./page.vue')) }),
};
