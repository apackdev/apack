import { vi } from 'vitest';
import { createSettingsMachine } from '../../../../src/features/settings/fe/machine.ts';
import { startHostSurface } from '../../host-surface.ts';

/** The Settings surface, over a connection and a window the spec plays */
export function startSettings() {
  const io = { restart: vi.fn(), report: vi.fn() };
  return Object.assign(startHostSurface('host/settings', createSettingsMachine(io)), { io });
}
