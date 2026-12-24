export type Contract = {
  state: { open: string | null; filter: { tag?: string } };
  inbox: { pack: { type: 'TAB.OPEN'; tab: string }; public: { type: 'SHOW' } };
};
