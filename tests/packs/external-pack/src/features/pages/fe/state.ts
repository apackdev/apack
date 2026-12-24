// A surface-only feature whose id default-setup already has: two packs, one `pages` feature each, and
// each surface runs under its own pack's id. Nothing here talks to a system — what it proves is the
// addressing, so it stays the smallest surface that can be navigated to and read.
import { state } from '#generated/state.ts';

export const id = 'pages' as const;

const pagesState = state<{ data: { label: string } }, never>()({
  data: { label: "the fixture's own pages" },
});

export default pagesState;
