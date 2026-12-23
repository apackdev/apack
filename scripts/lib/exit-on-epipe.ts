/**
 * Exit quietly when the thing reading our stdout goes away.
 *
 * `npm run chain | head` closes the pipe under the writer, and an unhandled EPIPE crashes with a stack
 * trace that reads like a chain failure and is not one. Piping is a normal thing to do to these commands —
 * `--dry` output especially — so they end the way `head` expects.
 *
 * `process.exit()` loses nothing here, because stdout is closed. While it is open, exiting may drop what a pipe has not
 * taken yet, and `process.exitCode` does not.
 */
export function exitOnEpipe(): void {
  process.stdout.on('error', (err: NodeJS.ErrnoException) => {
    // Only EPIPE: attaching a listener at all stops Node throwing on any stdout error, so anything else
    // would be swallowed silently, which is worse than the crash this prevents.
    if (err.code !== 'EPIPE') throw err;
    process.exit(0);
  });
}
