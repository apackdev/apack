import type * as lucide from 'lucide-vue-next';

/** An icon by its name in the Lucide set (https://lucide.dev/icons): `Sparkle` */
export type IconName = Exclude<keyof typeof lucide, `${string}Icon` | `Lucide${string}` | 'createLucideIcon' | 'icons'>;
