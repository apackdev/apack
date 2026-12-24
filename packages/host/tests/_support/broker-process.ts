// A broker that a case started itself, so that it can end it.
//
// **The code under test hands out no process.** It starts its broker detached and lets go of it, since a broker outlives
// whoever started it, so a case about a broker that dies would have nothing to end. The app looks for a broker before it
// starts one, and the one that is there already is the one it uses.
import { spawn } from 'node:child_process';
import * as net from 'node:net';
import { settles } from '@apackdev/sdk/testing/waiting';

export interface StartedBroker {
  /**
   * Ends it with no chance to say anything, which is the subject: `SIGKILL`. Resolves once it has exited.
   *
   * **Waited for, because a broker being killed still accepts connections.** Its listening socket takes a connect into the
   * backlog until the process is gone, so the next case would reach a broker that answers nothing.
   */
  kill(): Promise<void>;
}

/** Whether anything takes a connection at `socket` */
export const isListening = (socket: string): Promise<boolean> =>
  new Promise((resolve) => {
    const connection = net.createConnection(socket);
    connection.once('connect', () => {
      connection.destroy();
      resolve(true);
    });
    connection.once('error', () => resolve(false));
  });

/**
 * Starts `binary` listening at `socket`, resolving once it does. `key` is what the app would start it with (`brokerKey`),
 * for a case whose client asks the broker to prove itself.
 */
export async function startBrokerProcess(binary: string, socket: string, key?: string): Promise<StartedBroker> {
  const child = spawn(binary, ['serve', '--socket', socket], {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: key === undefined ? process.env : { ...process.env, APACK_TERMINAL_AUTH_KEY: key },
  });
  let said = '';
  child.stderr.setEncoding('utf8').on('data', (text: string) => (said += text));
  const ended = new Promise<string>((resolve) => {
    child.once('error', (error) => resolve(error.message));
    child.once('close', (code, signal) => resolve(`${signal ?? `status ${code}`}: ${said.trim()}`));
  });
  const listens = settles(async () => {
    if (!(await isListening(socket))) throw new Error(`Nothing listens at ${socket}`);
  });
  const failed = await Promise.race([ended, listens]);
  if (failed !== undefined) throw new Error(`The broker ended before it was listening (${failed})`);
  return {
    async kill() {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await ended;
    },
  };
}
