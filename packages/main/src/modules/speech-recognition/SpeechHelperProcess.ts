import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { app } from 'electron';
import { answerWhileWorking, processWork } from '@apackdev/sdk/progress';
import type { SpeechCommand, SpeechEvent } from './protocol.ts';

/** The helper on each system that has one, in the packaged app's resources and in a checkout */
const HELPERS: Partial<Record<NodeJS.Platform, { packaged: string; checkout: string }>> = {
  darwin: { packaged: 'native/speech/SpeechHelper', checkout: 'native/speech/macos/SpeechHelper' },
  win32: { packaged: 'native/speech/SpeechHelper.ps1', checkout: 'native/speech/windows/SpeechHelper.ps1' },
};

/** Where this system's helper is, when there is one */
function findHelper(): string | undefined {
  const helper = HELPERS[process.platform];
  if (!helper) return undefined;
  const file = app.isPackaged ? path.join(process.resourcesPath, helper.packaged) : path.join(app.getAppPath(), helper.checkout);
  return existsSync(file) ? file : undefined;
}

function spawnHelper(file: string): ChildProcessWithoutNullStreams {
  const cwd = path.dirname(file);
  if (process.platform !== 'win32') return spawn(file, [], { cwd });
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { cwd });
}

/** The system's own speech recogniser, in a process that takes commands and says what it hears, a line of JSON each */
export class SpeechHelperProcess {
  #child?: ChildProcessWithoutNullStreams;
  #ready?: Promise<void>;
  readonly #onEvent: (event: SpeechEvent) => void;

  constructor(onEvent: (event: SpeechEvent) => void) {
    this.#onEvent = onEvent;
  }

  static isAvailable(): boolean {
    return findHelper() !== undefined;
  }

  isRunning(): boolean {
    return this.#child !== undefined;
  }

  /** Settles once the helper takes commands, starting it when it isn't running */
  ready(): Promise<void> {
    if (!this.#child) this.#ready = this.#start();
    return this.#ready!;
  }

  async #start(): Promise<void> {
    const file = findHelper();
    if (!file) throw new Error('There is no speech helper for this system');
    const child = (this.#child = spawnHelper(file));
    const { promise: ready, resolve, reject } = Promise.withResolvers<void>();
    let isReady = false;
    const gone = (error: Error) => {
      reject(error);
      // Ended by `kill`, it is another one's turn or nobody's
      if (this.#child !== child) return;
      this.#child = undefined;
      if (isReady) this.#onEvent({ event: 'stopped' });
    };

    child.on('error', (error) => {
      console.error('[SpeechHelper] Process error:', error);
      gone(error);
    });
    // Once it has exited and every line it wrote is read
    child.on('close', (code, signal) => {
      console.log(`[SpeechHelper] Exited with code ${code}, signal ${signal}`);
      gone(new Error('The speech helper exited before it was ready'));
    });
    // A command written as it exits: the exit says so
    child.stdin.on('error', () => {});
    child.stderr.on('data', (data) => console.error(`[SpeechHelper] stderr: ${String(data).trim()}`));
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (!line.trim()) return;
      let event: SpeechEvent;
      try {
        event = JSON.parse(line);
      } catch {
        return console.warn('[SpeechHelper] Not an event:', line);
      }
      // A helper that was ended may still have words on their way
      if (this.#child !== child) return;
      // It says why it can't be used, a microphone it was refused for one, before it exits
      if (!isReady && event.event === 'error') return reject(new Error(event.message));
      if (event.event === 'ready') {
        isReady = true;
        resolve();
      }
      this.#onEvent(event);
    });

    try {
      // On macOS it asks the person for the microphone first, for as long as they take to answer. Elsewhere it is
      // waited for while it works, and never for a fixed time: a slow start on a busy machine is not a hang.
      if (process.platform === 'darwin' || child.pid === undefined) await ready;
      else await answerWhileWorking(ready, { work: processWork(child.pid), what: 'The speech helper' });
    } catch (error) {
      if (this.#child === child) this.kill();
      throw error;
    }
  }

  sendCommand(command: SpeechCommand): void {
    this.#child?.stdin.write(`${JSON.stringify(command)}\n`);
  }

  /** Ends the helper, and with it what it records */
  kill(): void {
    this.#child?.stdin.end();
    this.#child?.kill();
    this.#child = undefined;
  }
}
