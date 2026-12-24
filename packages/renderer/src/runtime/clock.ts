import { ClockController, type Clock } from '@apackdev/clock';

/**
 * One renderer window's shared clock, and the teardown hooks that must run before it closes.
 *
 * Views and other window-scoped clock consumers register cleanup via `onDispose`; `dispose()` runs every
 * registered hook in reverse registration order while the clock is still open, and closes it after them.
 */
export interface RendererClockLifecycle {
  readonly clock: Clock;
  /** Registers `listener` to run before the clock closes. Returns an unregister function. */
  onDispose(listener: () => void): () => void;
  /** Runs every registered cleanup hook, then closes the clock. Idempotent. */
  dispose(): void;
}

export function createRendererClockLifecycle(): RendererClockLifecycle {
  const controller = new ClockController();
  const listeners = new Set<() => void>();
  let disposed = false;

  return {
    clock: controller.clock,
    onDispose(listener: () => void): () => void {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      const toRun = [...listeners].reverse();
      listeners.clear();
      let firstError: unknown;
      let hasError = false;
      for (const listener of toRun) {
        try {
          listener();
        } catch (error) {
          if (!hasError) {
            hasError = true;
            firstError = error;
          }
        }
      }
      controller.close();
      if (hasError) throw firstError;
    },
  };
}
