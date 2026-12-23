/** What a window asks of the app itself */
export type ApplicationAsks = {
  /** Whether an entity is still there, which a window asks before it opens a link to one */
  entityExists: { args: { id: string }; answer: boolean };
};
