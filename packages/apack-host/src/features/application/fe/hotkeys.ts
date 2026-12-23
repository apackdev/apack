// What a hotkey does: the app's own first, then the open surface's, and any other surface's global ones.
import { processHotkeys } from '@apackdev/sdk/fe';
import type { AppSettings } from '@apackdev/sdk/types';
import type { ShellHandlers, ShellScope } from './shell-scope.ts';

export const hotkeyHandlers = ({ packs, settings }: ShellScope) =>
  ({
    PROCESS_GLOBAL_HOTKEY: (event, { data, raise }) => {
      if (data.hotkeysDisabled || data.palette.isOpen) return;
      const { hotkeyEvent, originalEvent } = event;
      const actionType = processHotkeys(hotkeyEvent, settings.port.get<AppSettings>({ kind: 'app' })?.hotkeys ?? {}, {
        toggleInspectionPanel: 'TOGGLE_INSPECTION_PANEL',
        switchSurfaceUp: 'SWITCH_SURFACE_UP',
        switchSurfaceDown: 'SWITCH_SURFACE_DOWN',
      });
      if (actionType) {
        originalEvent?.preventDefault();
        raise({ type: actionType });
      } else {
        raise({ type: 'FORWARD_HOTKEY', event: hotkeyEvent });
      }
    },

    FORWARD_HOTKEY: (event, { data, tell }) => {
      const hotkeyEvent = event.event;
      const activeId = data.activeSurfaceId;
      const bindings = packs.surfaceBindings();
      // Surfaces not open receive only their global hotkeys
      for (const id of data.surfaceIds) {
        if (id === activeId) continue;
        const surface = bindings.get(id)?.binding;
        const globalActions = surface?.hotkeys?.filter((h) => h.global).map((h) => h.action);
        if (globalActions?.length) {
          tell(
            { peer: 'shellDeliver' },
            {
              type: 'DELIVER',
              ref: id,
              event: { ...hotkeyEvent, allowedActions: new Set(globalActions) },
            },
          );
        }
      }
      // The surface open receives all of them
      tell({ peer: 'shellDeliver' }, { type: 'DELIVER', ref: activeId, event: { ...hotkeyEvent } });
    },

    HOTKEYS_RECORDING_START: () => ({ data: { hotkeysDisabled: true } }),

    HOTKEYS_RECORDING_END: () => ({ data: { hotkeysDisabled: false } }),
  }) satisfies ShellHandlers;
