import { ipcMain, app, type WebContents } from 'electron';
import type { AppModule } from '../../AppModule.ts';
import type { SpeechEvent } from './protocol.ts';
import { SpeechHelperProcess } from './SpeechHelperProcess.ts';

export function createSpeechRecognition(): AppModule {
  let helper: SpeechHelperProcess | null = null;
  let spawnPromise: Promise<SpeechHelperProcess> | null = null;
  let activeWebContents: WebContents | null = null;
  let teardownNavGuard: (() => void) | null = null;

  const emit = (event: SpeechEvent) => {
    if (activeWebContents && !activeWebContents.isDestroyed()) {
      activeWebContents.send('speech:event', event);
    }
  };

  /** Stop recording if the renderer reloads/navigates while a session is active. */
  function guardNavigation() {
    teardownNavGuard?.();
    if (!activeWebContents || activeWebContents.isDestroyed()) return;
    const wc = activeWebContents;
    const handler = (details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
      if (!details.isMainFrame || details.isSameDocument) return;
      if (helper?.isRunning()) helper.sendCommand({ command: 'stop' });
      teardownNavGuard?.();
      activeWebContents = null;
    };
    wc.on('did-start-navigation', handler);
    teardownNavGuard = () => {
      if (!wc.isDestroyed()) wc.removeListener('did-start-navigation', handler);
      teardownNavGuard = null;
    };
  }

  // Dedup concurrent calls: all callers share the same spawn promise until the helper is ready.
  async function ensureHelper(): Promise<SpeechHelperProcess> {
    if (helper?.isRunning()) return helper;
    if (spawnPromise) return spawnPromise;
    const h = new SpeechHelperProcess(emit);
    spawnPromise = h
      .spawn()
      .then(() => {
        helper = h;
        return h;
      })
      .finally(() => {
        spawnPromise = null;
      });
    return spawnPromise;
  }

  return {
    enable() {
      ipcMain.handle('speech:isAvailable', () => ({
        available: SpeechHelperProcess.isAvailable(),
      }));

      ipcMain.handle('speech:start', async (_event, lang?: string) => {
        activeWebContents = _event.sender;
        try {
          helper = await ensureHelper();
        } catch (err) {
          console.error('[SpeechRecognition] Failed to spawn helper:', err);
          helper = null;
          emit({
            event: 'error',
            code: 'spawn_failed',
            message: err instanceof Error ? err.message : 'Failed to start speech helper',
          });
          return;
        }
        helper.sendCommand({ command: 'start', lang });
        guardNavigation();
      });

      ipcMain.handle('speech:stop', () => {
        teardownNavGuard?.();
        if (helper?.isRunning()) {
          helper.sendCommand({ command: 'stop' });
        }
      });

      app.on('before-quit', () => {
        teardownNavGuard?.();
        if (helper) {
          helper.kill();
          helper = null;
        }
        activeWebContents = null;
      });
    },
  };
}
