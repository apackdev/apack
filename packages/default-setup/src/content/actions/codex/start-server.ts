/** CDX: Start Server — spawns the codex app-server on flow entry. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '../../../replaced/services.ts';
import { messageOf } from '../_helpers/error-message.ts';

export const meta: ActionMeta = {
  label: 'CDX: Start Server',
  description: 'Starts the Codex app-server subprocess if not already running.',
  category: 'codex',
  input: {},
};

export async function action(_params: Record<string, never>, services: Services) {
  const codex = services.codex;

  if (codex.status === 'ready') {
    return { success: true, alreadyRunning: true };
  }

  try {
    await codex.start();
    services.logger.info('[codex] app-server started on flow entry');
    return { success: true };
  } catch (err) {
    services.logger.error('[codex] failed to start app-server', { error: messageOf(err) });
    return { success: false, error: messageOf(err) };
  }
}
