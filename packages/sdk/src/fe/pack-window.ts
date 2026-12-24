// What a pack's components go through, by the names of its features: its `#generated/fe`.
import { vueBinding } from '@apackdev/state/vue';
import type { PackWindow, WindowParts } from '../generated/index.ts';
import { resolveName } from '../ids/refs.ts';
import { useFeature } from './feature.ts';
import { untypedOpenSurface, type SurfaceEvent } from './navigation.ts';
import { untypedUseSettings } from './settings.ts';

/** The window of pack `packId`. A bare name is a feature of its own */
export function packWindow<Parts extends WindowParts>(packId: string): PackWindow<Parts> {
  const named = (name: string) => resolveName(name, packId);
  const window = {
    ...vueBinding<Parts['machines']>(named),
    useFeature: (feature: string) => useFeature<object>(named(feature)),
    useSettings: (feature: string) => untypedUseSettings({ kind: 'feature', featureRef: named(feature) }),
    usePackSettings: (groupId: string) => untypedUseSettings({ kind: 'pack', packId, groupId }),
    useAppSettings: () => untypedUseSettings({ kind: 'app' }),
    openSurface: (surface: string, event?: SurfaceEvent | SurfaceEvent[]) => untypedOpenSurface(named(surface), event),
  };
  return window as unknown as PackWindow<Parts>;
}
