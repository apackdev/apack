// The app shell's client to the backend, over this window's connection.
import { HOST, type ShellClient } from '@apackdev/host/fe';
import { BUS_LINK_TARGET, BUS_SEND_ASK, encodeBusSendPayload } from '@apackdev/host/transport/link-protocol';
import { _askOver } from '@apackdev/sdk/events';
import type { ViewUpdate } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { windowCatalog } from '@/runtime/catalog';
import { windowPrompts } from '@/runtime/prompts';
import { windowSettings } from '@/runtime/settings';
import { windowTransport } from '@/transport';

/** What an ask was answered; throws why it was not */
async function ask(...asking: [to: string, name: string, args: object, options?: { signal: AbortSignal }]): Promise<unknown> {
  const outcome = await _askOver(windowTransport, ...asking);
  if (!outcome.ok) throw new Error(outcome.failure.message);
  return outcome.value;
}

export const feClient: ShellClient = {
  send: (message, refused) => {
    ask(BUS_LINK_TARGET, BUS_SEND_ASK, encodeBusSendPayload(message)).catch((error: unknown) => {
      const report = `Couldn't send ${message.event.type} to ${message.to}: ${errorMessage(error)}`;
      console.error(`[fe-client] ${report}`);
      window.electronAPI?.rendererLog?.write({ level: 'error', source: 'fe-client', message: report }).catch(() => {});
      if (!message.answering) windowPrompts.notify({ kind: 'error', title: report });
      refused?.();
    });
  },

  subscribe: (connection) => {
    /** The connection the packs and the settings are being waited for over */
    let latest = 0;
    const lose = () => {
      latest++;
      windowSettings.disconnect();
      windowCatalog.disconnect();
    };
    const unsubscribe = windowTransport.subscribe({
      onConnected: () => {
        const mine = ++latest;
        // The shell starts from both: it loads the frontends of the packs that run, and each reads its settings
        Promise.all([windowCatalog.connect(), windowSettings.connect()]).then(
          () => {
            if (mine === latest) connection.onConnected();
          },
          (error: unknown) => {
            if (mine === latest) connection.onFailed(errorMessage(error));
          },
        );
      },
      onDisconnected: () => {
        lose();
        connection.onDisconnected();
      },
      onFailed: connection.onFailed,
      onMessage: connection.onMessage,
    });
    return () => {
      unsubscribe();
      lose();
    };
  },

  watchView: ({ ref, view, args }, observer) => {
    const following = windowTransport.follow(
      ref,
      view,
      args,
      (update) => observer(update as ViewUpdate),
      ({ message }) => observer({ ok: false, error: message, commit: 0 }),
    );
    return () => following.stop();
  },

  packClientReady: async (packId, registrationId) => {
    await ask(HOST.packs, 'clientReady', { packId, registrationId });
  },

  entityExists: async (id, signal) => (await ask(HOST.application, 'entityExists', { id }, { signal })) as boolean,

  describeConnection: () =>
    window.electronAPI?.apiStatus
      ?.getStatus()
      .then((status) =>
        [
          'The backend did not respond within 30 seconds.',
          '',
          `Startup ID: ${status.startupId || window.electronAPI?.startupId || 'unknown'}`,
          `API running: ${status.running ? 'yes' : 'no'}`,
          `Restart attempts: ${status.restartAttempts}`,
          status.error ? `Last backend error: ${typeof status.error === 'string' ? status.error : status.error.message}` : undefined,
          '',
          `Main log: ${status.logPath}`,
          `Renderer log: ${status.rendererLogPath}`,
          `App events log: ${status.appEventsLogPath}`,
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .catch(() => 'The backend did not respond within 30 seconds and API status could not be read.')
    ?? Promise.resolve('The backend did not respond within 30 seconds, and this window has no API status to read.'),
};
