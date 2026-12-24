// The app's own features, as the pack `host`: every host module names them from here. Pack code writes them as
// `'host/<feature>'`, which its generated types check. Frontend-safe: imports only `@apackdev/sdk/define`.
import { HOST_PACK_ID, resolveName } from '@apackdev/sdk/define';

export const HOST = {
  /** The bus itself, which is told facts about the app: not a feature, but spelled as one */
  bus: resolveName('bus', HOST_PACK_ID),
  /** The app shell: its backend system keeps the shell's state, and the renderer's application actor is its surface */
  application: resolveName('application', HOST_PACK_ID),
  /** Installing, updating and toggling packs, as it is asked to: a page of Settings shows them */
  packs: resolveName('packs', HOST_PACK_ID),
  /** The app's settings: what changes them, and the renderer's Settings surface */
  settings: resolveName('settings', HOST_PACK_ID),
  /** The user's API keys */
  secrets: resolveName('secrets', HOST_PACK_ID),
  help: resolveName('help', HOST_PACK_ID),
  /** The Developer page: the app's data and its logs, which the CLI's `apack db` and the test harness ask as well */
  developer: resolveName('developer', HOST_PACK_ID),
} as const;
