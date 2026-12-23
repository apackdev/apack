import settingsMachine from '../../../../src/features/settings/fe/machine.ts';
import { startHostSurface } from '../../host-surface.ts';

/** The Settings surface, over a connection the spec plays */
export const startSettings = () => startHostSurface('host/settings', settingsMachine);
