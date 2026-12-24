// What the machine answers, and what it takes and sends (`incoming`, `outgoing`: unions of events) once it does. In a file
// of its own, so that a feature this one uses can use it in turn.
export type Contract = {
  asks: {
    status: { answer: { ready: boolean } };
  };
};
