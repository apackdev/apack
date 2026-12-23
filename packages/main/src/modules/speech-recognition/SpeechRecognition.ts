import type { BrowserWindow } from 'electron';
import type { AppModule } from '../../AppModule.ts';
import { onAsk, tellWindow } from '../../ipc.ts';
import type { SpeechEvent } from './protocol.ts';
import { SpeechHelperProcess } from './SpeechHelperProcess.ts';

/**
 * Speech to text for the windows, by the system's own recogniser.
 *
 * **Each window that dictates has a helper of its own, kept until its page goes.** A recogniser gives its last words
 * after it has said that it stopped, and nothing in them says whose they are: from one helper for every window, what
 * was said into one would be typed into the next. Only one records at a time, so a window's start stops the others.
 */
export function createSpeechRecognition(): AppModule {
  const dictations = new Map<BrowserWindow, Dictation>();

  /** Follows the page of `window`, whose going ends its helper: nothing records for a page that isn't there */
  function begin(window: BrowserWindow): Dictation {
    const dictation = new Dictation((event) => tellWindow(window, 'speech:event', event));
    const page = window.webContents;
    const end = () => {
      page.off('did-start-navigation', navigated);
      page.off('render-process-gone', end);
      page.off('destroyed', end);
      dictations.delete(window);
      dictation.end();
    };
    const navigated = (details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
      if (details.isMainFrame && !details.isSameDocument) end();
    };
    page.on('did-start-navigation', navigated);
    page.on('render-process-gone', end);
    page.on('destroyed', end);
    dictations.set(window, dictation);
    return dictation;
  }

  return {
    enable() {
      onAsk('speech:is-available', () => ({ available: SpeechHelperProcess.isAvailable() }));
      onAsk('speech:start', (window, lang) => {
        for (const [other, dictation] of dictations) if (other !== window) dictation.stop();
        return (dictations.get(window) ?? begin(window)).start(lang);
      });
      onAsk('speech:stop', (window) => dictations.get(window)?.stop());
    },
  };
}

/** What one window dictates, told as the recogniser hears it */
class Dictation {
  readonly #helper: SpeechHelperProcess;
  readonly #tell: (event: SpeechEvent) => void;
  /** The start that waits for the helper to be ready, if there is one */
  #waiting?: symbol;

  constructor(tell: (event: SpeechEvent) => void) {
    this.#tell = tell;
    this.#helper = new SpeechHelperProcess(tell);
  }

  async start(lang?: string): Promise<void> {
    const mine = (this.#waiting = Symbol('start'));
    const failure = await this.#helper.ready().then(
      () => undefined,
      (error: Error) => error,
    );
    // Stopped, or asked for again, while the helper started
    if (this.#waiting !== mine) return;
    this.#waiting = undefined;
    if (!failure) return this.#helper.sendCommand({ command: 'start', lang });
    console.error('[SpeechRecognition] The helper could not be started:', failure);
    this.#tell({ event: 'error', code: 'spawn_failed', message: failure.message });
  }

  stop(): void {
    // The recogniser says that it stopped, unless it was never told to start
    if (!this.#waiting) return this.#helper.sendCommand({ command: 'stop' });
    this.#waiting = undefined;
    this.#tell({ event: 'stopped' });
  }

  end(): void {
    this.#waiting = undefined;
    this.#helper.kill();
  }
}
