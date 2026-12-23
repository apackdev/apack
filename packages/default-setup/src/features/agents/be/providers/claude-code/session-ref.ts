// How the app names a Claude session to go on with: by the session's own id, or as `<id>@<reply>` for a copy of it up to
// that reply, `<id>@` for one of all of it. The CLI makes the copy as it takes the next turn, and says its id then.

export const idOf = (ref: string) => ref.split('@')[0];

export const copyOf = (ref: string, upTo = '') => (upTo || !ref.includes('@') ? `${idOf(ref)}@${upTo}` : ref);

/** The flags that have the CLI go on with a session */
export function resuming(ref: string): string[] {
  const [id, upTo] = ref.split('@');
  return ['--resume', id, ...(upTo === undefined ? [] : ['--fork-session']), ...(upTo ? ['--resume-session-at', upTo] : [])];
}
