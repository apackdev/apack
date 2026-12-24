export type Contract = {
  state: { open: string | null; filter: { tag?: string } };
  inbox: { type: 'TAB.OPEN'; tab: string } | { type: 'SHOW' };
};
