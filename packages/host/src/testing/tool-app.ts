import { errorMessage } from '@apackdev/sdk/utils/pure';
import { accept, join, stream, type Port } from '@apackdev/link';
import { behindSignIn } from '../transport/sign-in.ts';
import { startToolSocketServer } from '../transport/tool-socket.ts';

export interface ToolApp {
  appDir: string;
  token?: string;
  /** Answers an ask, or throws why not. The failure's kind is the error's `kind`, or `failed` */
  answer?: (to: string, name: string, args: unknown) => unknown;
  tell?: Port['tell'];
  follow?: Port['follow'];
}

/** A running app as the tools on this machine reach one: a tool socket in `appDir` and its `api-runtime.json` */
export async function serveToolApp({ appDir, token = 'the-token', answer, tell = () => {}, follow }: ToolApp) {
  const port: Port = {
    tell,
    ask(to, name, args, _heard, ended) {
      void (async () => {
        if (!answer) throw new Error(`This app answers nothing, and was asked ${to} ${name}`);
        return answer(to, name, args);
      })().then(
        (value) => ended({ ok: true, value }),
        (error: { kind?: string }) => ended({ ok: false, failure: { kind: error.kind ?? 'failed', message: errorMessage(error) } }),
      );
      return () => {};
    },
    follow:
      follow
      ?? ((_feature, _view, _args, _shown, over) => {
        over({ kind: 'unavailable', message: 'This app has no views' });
        return { stop: () => {} };
      }),
  };
  const connections = accept<number>((link) => {
    const served = behindSignIn(port, token, () => {});
    join(link, served);
  });
  let connected = 0;
  const { address, close } = await startToolSocketServer({
    appDir,
    token,
    onConnection: (socket) => connections.take(stream(socket), ++connected),
  });
  return {
    address,
    /** Quits, as an app does: every connection ends, and the socket and its file go */
    async close(): Promise<void> {
      connections.close('ended');
      await close();
    },
  };
}
