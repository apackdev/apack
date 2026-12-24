// The hotkeys that features keep among their settings: a press that no command took goes to the open surface, and to every
// other that has a global one, each of which looks for it among its own.
import type { ShellHandlers, ShellScope } from './shell-scope.ts';

export const hotkeyHandlers = ({ packs }: ShellScope) =>
  ({
    FORWARD_HOTKEY: ({ event }, { data, tell }) => {
      if (data.hotkeysDisabled || data.palette.isOpen) return;
      const activeId = data.activeSurfaceId;
      const bindings = packs.surfaceBindings();
      for (const id of data.surfaceIds) {
        if (id === activeId) continue;
        const surface = bindings.get(id)?.binding;
        const globalActions = surface?.hotkeys?.filter((h) => h.global).map((h) => h.action);
        if (globalActions?.length) {
          tell({ peer: 'shellDeliver' }, { type: 'DELIVER', ref: id, event: { ...event, allowedActions: new Set(globalActions) } });
        }
      }
      tell({ peer: 'shellDeliver' }, { type: 'DELIVER', ref: activeId, event: { ...event } });
    },

    HOTKEYS_RECORDING_START: () => ({ data: { hotkeysDisabled: true } }),

    HOTKEYS_RECORDING_END: () => ({ data: { hotkeysDisabled: false } }),
  }) satisfies ShellHandlers;
