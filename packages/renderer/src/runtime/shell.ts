// This window's app shell: the host's `@apackdev/state` shell (`createShell`, @apackdev/host/fe) over this window's I/O.
// Every member below is one adapter or one resource, so what the window gives the host is the list in this call.
import type { Defect } from '@apackdev/state';
import { createPackFrontends, createShell, type ShellParams, type ShellRuntime } from '@apackdev/host/fe';
import type { _HostBridge } from '@apackdev/sdk/fe';
import { windowNotify } from '@/adapters/notify';
import { packFrontendIO } from '@/adapters/pack-frontends';
import { windowStorage } from '@/adapters/storage';
import { windowCatalog } from '@/runtime/catalog';
import { fePacks } from '@/runtime/packs';
import { windowSettings } from '@/runtime/settings';
import { feClient } from '@/transport/client';

const packFrontends = createPackFrontends(packFrontendIO, fePacks);

/** The app shell over this window's I/O; started by main.ts under `HOST.application` */
export function createAppShell(params?: ShellParams, onDefect?: (defect: Defect) => void): ShellRuntime {
  const bridge = window.electronAPI as _HostBridge | undefined;
  return createShell(
    {
      packs: fePacks,
      catalog: windowCatalog,
      settings: windowSettings,
      client: feClient,
      packFrontends,
      storage: windowStorage,
      notify: windowNotify,
      target: window,
      pageKeys: bridge?.pageKeys,
      attention: bridge?.attention,
      ...(onDefect ? { onDefect } : {}),
    },
    params,
  );
}
