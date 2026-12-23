import { MessageChannelMain, type MessagePortMain } from 'electron';
import type { ApiGeneration, MainPorts, MainTells } from '@app/preload/ipc';
import { logWarn } from './logger.ts';

const PORT = 'api:port' satisfies keyof MainPorts;
const PORT_CLOSED = 'api:port-closed' satisfies keyof MainTells;

/** Structural slice of Electron's `MessagePortMain` that `PortBroker` transfers or closes on failure. */
export interface BrokerMessagePort {
  close(): void;
}

/** Structural slice of Electron's `MessageChannelMain` so unit tests can drive port handoffs without Electron. */
export interface BrokerMessageChannel<P extends BrokerMessagePort = MessagePortMain> {
  readonly port1: P;
  readonly port2: P;
}

/** Structural slice of the API `UtilityProcess` that receives one end of each brokered channel. */
export interface PortBackend<P extends BrokerMessagePort = MessagePortMain> {
  postMessage(message: unknown, transfer?: P[]): void;
}

/** Structural slice of Electron's `WebContents` that receives the window end of a brokered channel. */
export interface PortWebContents<P extends BrokerMessagePort = MessagePortMain> {
  readonly id: number;
  isDestroyed(): boolean;
  postMessage(channel: typeof PORT, sent: ApiGeneration, transfer?: P[]): void;
  send(channel: typeof PORT_CLOSED, closed: ApiGeneration): void;
  once(event: 'destroyed' | 'render-process-gone', listener: () => void): unknown;
}

export interface PortBrokerOptions<P extends BrokerMessagePort = MessagePortMain> {
  /** Creates a paired channel; defaults to Electron's `new MessageChannelMain()`. */
  createChannel?: () => BrokerMessageChannel<P>;
}

/**
 * Brokers direct `MessageChannelMain` pairs between app windows and the API `UtilityProcess`.
 *
 * Main never forwards payload frames: it mints a channel per window, transfers `port1` to the backend and
 * `port2` to the window, and watches backend exits so windows learn immediately when a backend process dies
 * (Chromium's DOM `MessagePort` has no `'close'` event). On backend restart or reload, every live registered
 * window automatically receives a fresh channel with an incremented `generation`.
 */
export class PortBroker<P extends BrokerMessagePort = MessagePortMain> {
  private readonly createChannel: () => BrokerMessageChannel<P>;
  private readonly windows = new Map<number, PortWebContents<P>>();
  private backend?: PortBackend<P>;
  private generation = 0;

  constructor(options: PortBrokerOptions<P> = {}) {
    this.createChannel = options.createChannel ?? (() => new MessageChannelMain() as unknown as BrokerMessageChannel<P>);
  }

  /** Registers a window by its page and hands it a direct backend port immediately if the backend is ready. */
  requestPort(sender: PortWebContents<P>): boolean {
    if (sender.isDestroyed()) return false;
    const isNew = !this.windows.has(sender.id);
    this.windows.set(sender.id, sender);
    if (isNew) {
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        if (this.windows.get(sender.id) !== sender) return;
        this.windows.delete(sender.id);
        this.notifyWindowGone(sender.id);
      };
      sender.once('destroyed', release);
      sender.once('render-process-gone', release);
    }
    if (this.backend) {
      return this.handoff(sender, this.backend, this.generation);
    }
    return true;
  }

  /** Marks the backend ready and hands a fresh channel to every currently registered live window. */
  onBackendReady(backend: PortBackend<P>): number {
    this.backend = backend;
    this.generation += 1;
    const generation = this.generation;
    for (const [id, sender] of Array.from(this.windows)) {
      if (sender.isDestroyed()) {
        this.windows.delete(id);
        continue;
      }
      this.handoff(sender, backend, generation);
    }
    return generation;
  }

  /**
   * Notifies every live registered window that the current backend process is gone.
   *
   * Idempotent for a given backend lifecycle: calling it from both `stop()` (reload/quit) and `exit` only
   * notifies windows once.
   */
  onBackendStopped(): void {
    if (!this.backend) return;
    const closedGeneration = this.generation;
    this.backend = undefined;
    for (const [id, sender] of Array.from(this.windows)) {
      if (sender.isDestroyed()) {
        this.windows.delete(id);
        continue;
      }
      try {
        sender.send(PORT_CLOSED, { generation: closedGeneration });
      } catch {
        this.windows.delete(id);
      }
    }
  }

  /** Current backend generation (0 before the first ready backend). */
  getGeneration(): number {
    return this.generation;
  }

  /** Number of live registered windows currently tracked by this broker. */
  windowCount(): number {
    return this.windows.size;
  }

  private notifyWindowGone(windowId: number): void {
    if (!this.backend) return;
    try {
      this.backend.postMessage({ type: 'window-gone', windowId });
    } catch (error) {
      logWarn('[MAIN] Failed to notify backend of window teardown:', error);
    }
  }

  private handoff(sender: PortWebContents<P>, backend: PortBackend<P>, generation: number): boolean {
    const { port1, port2 } = this.createChannel();
    let backendReceived = false;
    try {
      backend.postMessage({ type: 'window-port', windowId: sender.id, generation }, [port1]);
      backendReceived = true;
      sender.postMessage(PORT, { generation }, [port2]);
      return true;
    } catch (error) {
      logWarn('[MAIN] Failed to transfer MessageChannelMain pair between backend and window:', error);
      if (!backendReceived) {
        try {
          port1.close();
        } catch {
          /* already closed */
        }
      }
      try {
        port2.close();
      } catch {
        /* already closed */
      }
      if (sender.isDestroyed()) this.windows.delete(sender.id);
      return false;
    }
  }
}
