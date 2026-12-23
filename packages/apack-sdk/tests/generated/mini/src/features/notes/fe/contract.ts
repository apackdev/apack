export type Contract = {
  state: { open: string | null };
  inbox: { pack: { type: 'TAB.OPEN'; tab: string }; public: { type: 'SHOW' } };
};
