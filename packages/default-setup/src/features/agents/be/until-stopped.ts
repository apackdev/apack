// What goes on with the agents beside their turns ends with the app, or with the pack where that is reloaded, and nothing is
// begun after that: nobody would end an agent that is started then.

let stopping = new AbortController();

/** Aborts once the app is closing, or the pack is stopping. To be taken before the first wait of what it is for */
export const untilStopped = (): AbortSignal => stopping.signal;

/** What is begun from here on is for the app, or the pack, that starts next */
export function stopAsides(): void {
  stopping.abort();
  stopping = new AbortController();
}
