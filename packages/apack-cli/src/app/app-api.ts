import * as path from 'node:path';
import { resolveAppEnvironment, type AppEnv } from '@apackdev/sdk/env';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { connectToolClient, ToolAskError, type ToolClient } from '@apackdev/host/transport/tool-client';
import { inspectApiRuntimeFile, runtimeFilePath } from '@apackdev/host/transport/tool-socket';

/**
 * Handing a build to a running app, and what that came to: `devReload` and `devInstall`, which its packs answer over
 * the local tool socket.
 */

/**
 * Where an app is: the build it is, and the profile it keeps its data in.
 *
 * The same pair `resolveAppEnvironment` takes, under the same two words — it is handed straight to it, so a
 * second vocabulary here would be one translation step for nothing.
 */
export interface AppPlace {
  env: AppEnv;
  userDataDir?: string;
}

/** The running app's local tool socket address and auth token, from `<appDir>/api-runtime.json`. */
function findAppToolSocket(place: AppPlace): { socket: string; token: string; pid: number } | { problem: string } {
  const { appDir } = resolveAppEnvironment(place);
  const file = runtimeFilePath(appDir);
  const inspected = inspectApiRuntimeFile(appDir);
  if (inspected.status === 'missing' || inspected.status === 'stale') {
    return { problem: `no running ${place.env} app in ${file}` };
  }
  if (inspected.status === 'corrupt') {
    return { problem: `couldn't read ${file}` };
  }
  const { record } = inspected;
  if (!record.socket || !record.token) {
    return { problem: `the running ${place.env} app (pid ${record.pid}) exposes no local tool socket` };
  }
  return { socket: record.socket, token: record.token, pid: record.pid };
}

/**
 * What handing a request to the app came to. `detail` says which of the several ways it failed, since they ask
 * different things of the author: start the app, look at its logs, or check the local tool socket.
 */
export type AppDelivery =
  /** The app took it */
  | { status: 'delivered' }
  /** No live `api-runtime.json` with a tool socket to reach an app with */
  | { status: 'not-running'; detail: string }
  /** The app answered and refused, or couldn't do it */
  | { status: 'failed'; detail: string }
  /** Nothing answered on the local tool socket the app published */
  | { status: 'unreachable'; detail: string };

/** What handing a build to the app came to, which may also be that it already runs it */
export type DevDelivery =
  | AppDelivery
  /** The app already runs this build's backend; Vite serves the rest */
  | { status: 'current' };

async function askPacks(place: AppPlace, name: 'devReload' | 'devInstall', args: object): Promise<AppDelivery> {
  const found = findAppToolSocket(place);
  if ('problem' in found) return { status: 'not-running', detail: found.problem };

  let client: ToolClient;
  try {
    client = await connectToolClient(found);
  } catch (err) {
    return { status: 'unreachable', detail: `${found.socket}: ${errorMessage(err)}` };
  }

  try {
    await client.ask('host/packs', name, args);
    return { status: 'delivered' };
  } catch (err) {
    if (err instanceof ToolAskError && err.kind === 'disconnected') {
      return { status: 'unreachable', detail: `${found.socket}: ${err.message}` };
    }
    return { status: 'failed', detail: errorMessage(err) };
  } finally {
    await client.close();
  }
}

/** Asks the running app to reload a pack's runtime */
export function reloadPack(packId: string, place: AppPlace = { env: 'development' }): Promise<DevDelivery> {
  return askPacks(place, 'devReload', { packId });
}

/**
 * Asks the running app to install the build in a pack's source directory and start it. The app copies the
 * files and loads them itself, so nothing else it does can load a half-copied build.
 */
export function installPackInApp(root: string, place: AppPlace = { env: 'development' }): Promise<DevDelivery> {
  return askPacks(place, 'devInstall', { root: path.resolve(root) });
}
