/** One step of a build, timed. The line it prints is `<stage>  <ms> ms`, and what it produced when there is something to say */
export type Stage = <T>(name: string, run: () => T | Promise<T>, produced?: (result: T) => string | undefined) => Promise<T>;

/** Times a build stage by stage, so its cost can be read: each line is printed as its stage ends */
export function timedStages(print: (line: string) => void = console.log): { stage: Stage; elapsed: () => number } {
  const started = performance.now();
  return {
    async stage(name, run, produced) {
      const from = performance.now();
      let detail: string | undefined = 'failed';
      try {
        const result = await run();
        detail = produced?.(result);
        return result;
      } finally {
        print(`  ${name.padEnd(12)}${String(Math.round(performance.now() - from)).padStart(7)} ms${detail ? `   ${detail}` : ''}`);
      }
    },
    elapsed: () => performance.now() - started,
  };
}
