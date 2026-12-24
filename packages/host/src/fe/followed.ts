// A value of the host's that a window is built from, held for as long as the window lives: what the packs declare, the
// settings. Followed again on each connection.
import { createLogger } from '@apackdev/sdk/events';

/** Follows a view until the stop it returns is called: each value it has, or why it can have no more */
export type FollowView<T> = (next: (value: T) => void, over: (why: string) => void) => () => void;

export interface Followed<T> {
  /** The last value, kept while disconnected: `status` says whether it is still what the host has */
  value(): T | undefined;
  /** `loading`: waiting for a connection's first value */
  status(): 'loading' | 'ready' | 'disconnected';
  /** Calls `listener` whenever either of the above changed; returns the unsubscribe */
  subscribe(listener: () => void): () => void;
  /** Follows it on a new connection. Resolves with this connection's first value, and rejects when there will be none */
  connect(): Promise<void>;
  disconnect(): void;
}

export function createFollowed<T>(name: string, follow: FollowView<T>): Followed<T> {
  const logger = createLogger(name);
  /** Never changed in place, so one that subscribes or leaves while the others are told does so for the next change */
  let listeners: readonly (() => void)[] = [];
  let value: T | undefined;
  let status: ReturnType<Followed<T>['status']> = 'loading';
  let leave: (() => void) | undefined;

  const become = (next: typeof status) => {
    status = next;
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        logger.error('A listener failed:', error as Error);
      }
    }
  };

  return {
    value: () => value,
    status: () => status,
    subscribe(listener) {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((each) => each !== listener);
      };
    },
    connect() {
      leave?.();
      return new Promise((resolve, reject) => {
        // What a past connection still delivers is not taken
        let current = true;
        let stop: (() => void) | undefined;
        leave = () => {
          current = false;
          stop?.();
          reject(new Error('The connection ended'));
        };
        become('loading');
        const unfollow = follow(
          (next) => {
            if (!current) return;
            value = next;
            become('ready');
            resolve();
          },
          (why) => {
            if (!current) return;
            logger.error(`No longer followed: ${why}`);
            become('disconnected');
            reject(new Error(why));
          },
        );
        if (current) stop = unfollow;
        else unfollow();
      });
    },
    disconnect() {
      leave?.();
      leave = undefined;
      if (status !== 'disconnected') become('disconnected');
    },
  };
}
