// The user's panel sizes: each change is saved, for the next window to open with.
import type { ShellPanelSizes } from '@apackdev/sdk/fe';
import { chatMaximized, chatRestored, chatShown, inspectionToggled, resized } from './layout.ts';
import type { ShellHandlers, ShellScope } from './shell-scope.ts';
import type { ShellStorage } from './types.ts';

/** Sizes the user chose, which the next window opens with; sizes set for the moment are assigned without it */
export function saved(storage: ShellStorage, sizes: ShellPanelSizes): ShellPanelSizes {
  storage.savePanelSizes(sizes);
  return sizes;
}

export const panelHandlers = ({ storage }: ShellScope) =>
  ({
    RESIZE_PANEL: (event, { data }) => ({
      data: { panelSizes: saved(storage, resized(data.panelSizes, event.panel, event.size)) },
    }),

    TOGGLE_INSPECTION_PANEL: (_event, { data }) => ({
      data: { panelSizes: saved(storage, inspectionToggled(data.panelSizes)) },
    }),

    SHOW_SIDE_PANEL: (_event, { data }) => {
      if (data.panelSizes.inspectionWidth > 0) return;
      return { data: { panelSizes: saved(storage, inspectionToggled(data.panelSizes)) } };
    },

    SHOW_CHAT: (_event, { data }) => {
      const sizes = chatShown(data.panelSizes);
      if (sizes !== data.panelSizes) return { data: { panelSizes: saved(storage, sizes) } };
    },

    MAXIMIZE_CHAT: (_event, { data }) => ({
      data: { panelSizes: saved(storage, chatMaximized(data.panelSizes)) },
    }),

    RESTORE_CHAT: (_event, { data }) => ({
      data: { panelSizes: saved(storage, chatRestored(data.panelSizes)) },
    }),
  }) satisfies ShellHandlers;
