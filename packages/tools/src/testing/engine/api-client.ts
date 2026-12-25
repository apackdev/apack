// The drive session's own connection to the running app, over its local tool socket: `/query` keeps working while the
// window's connection is broken.
//
// **No reconnection, deliberately.** A session is one run against one app launch, and its connection ends only when the
// app closes or its API restarts. A new one would have missed what happened between, and nothing would say so: every
// verb asked after the end says that it has ended instead.
import type { ViewUpdate } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { tellAndWait } from '@apackdev/host/transport/client-end';
import { connectToolClient, type ToolAddress } from '@apackdev/host/transport/tool-client';
import type { SessionApi } from './session.ts';

export async function connectApiClient(address: ToolAddress): Promise<SessionApi & { close(): Promise<void> }> {
  const app = await connectToolClient(address).catch((error: unknown) => {
    throw new Error(`Couldn't reach the app: ${errorMessage(error)}`, { cause: error });
  });
  return {
    ask: app.ask,
    send: (to, event) => tellAndWait(app, to, event),
    read: <Value>(feature: string, view: string) => {
      const { promise, resolve, reject } = Promise.withResolvers<Value>();
      const following = app.port.follow(
        feature,
        view,
        {},
        (shown) => {
          const update = shown as ViewUpdate<Value>;
          if (update.ok) resolve(update.value);
          else reject(new Error(update.error));
        },
        ({ message }) => reject(new Error(message)),
      );
      return promise.finally(() => following.stop());
    },
    close: app.close,
  };
}
