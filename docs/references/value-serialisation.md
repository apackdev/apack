# What each value-serialising pass decided

Five passes in this repo take an arbitrary runtime value and make something storable or sendable out of it.
They are not copies of one another: each answers to a different consumer, and where they differ it is almost
always on purpose. This table is so those decisions can be read in one place rather than reconstructed from
five files — and so that a gap nobody decided shows up as an odd cell.

**The cells are data, not prose.** They live in `@apackdev/sdk/testing/serialisation-matrix` — a source-only
export, so no pack can resolve it — and three suites assert their own rows against it: `@app/server`'s
`encoder.spec.ts`, `@apackdev/tools`'s `db-output.spec.ts` and `@apackdev/sdk`'s `serialisation-matrix.spec.ts`. No
package may import all five passes (`@app/internal-repo-checks` is allowed `@apackdev/sdk` and `@apackdev/host` only), which
is why it is declared once and checked from three places rather than derived in one. A wrong cell fails the suite
that owns it; this table is the same answers in prose, and the data is what holds.

| | BigInt | a true loop | the same object twice | Date | a throwing getter | depth | function | `undefined` |
|---|---|---|---|---|---|---|---|---|
| **`safeJsonCodec`**<br>`packages/server/src/transport/encoder.ts` | digits | `[circular]` where it closes | kept twice | ISO string | throws a `TypeError`, which refuses that frame alone | no cap — a stack overflow in both passes refuses the frame | dropped | dropped |
| **`toJSON`** / `safely`<br>`packages/tools/src/commands/db/output.ts` | digits | `[Repeated]` | `[Repeated]` | ISO string | throws | no cap | dropped | dropped |
| **`serializable`**<br>`packages/sdk/src/logger/logger.ts` | digits | `[Repeated]`¹ | `[Repeated]`¹ | ISO string | throws | no cap | `[Function]` | `[Undefined]` |
| **`redactSecrets`**<br>`packages/sdk/src/utils/redact.ts` | **kept as a BigInt** | `[Circular Reference]` where it closes | kept twice | kept as a Date | throws | 50 → `[Too deep]` | kept | kept |
| **`truncateResult`**<br>`packages/sdk/src/utils/truncate-result.ts` | digits | `[Circular]` where it closes | kept twice | ISO string | the field → `[Unreadable]` | 10 → `[Max depth exceeded]` | kept | kept |

¹ Unreachable through the logger, which is the only caller: `redactSecrets` runs first, cuts a loop and copies
a repeat into a fresh object, so nothing reaches `serializable` twice. It stays because that function's
contract is standalone.

## Why they differ

**"The same object twice" is the deliberate split, and three specs pin three answers.** A seen-set marks the
second sighting of anything; a path-set marks only a value that reaches itself. Which is right depends on what
the output is for. `apack db` prints rows a person reads, where a large entity repeated across twenty rows is
noise, so it collapses — and because a seen-set has no path, one honest marker covers both conditions, which
is why it reads `[Repeated]` and not `[Circular]`. The encoder, `redactSecrets` and `truncateResult` are
building a value something else will read, where dropping a legitimately shared object would be data loss, so
they keep it and mark only a loop.

**`redactSecrets` keeps a BigInt, and that is the boundary rather than an omission.** It redacts; it is not
the pass that makes a value JSON can hold. Whoever stringifies afterwards owns that, and each of them does.
Moving the fix into it would silently change a number's type for every caller, so `redact.spec.ts` pins the
pass-through.

**The encoder refuses one frame, never the connection.** `@apackdev/link` takes a `TypeError` from its codec as this
frame's failure: the ask or view it answered fails, and the next frame is sent. That is also why the encoder alone has
no depth cap: for a frame on a wire, the honest answer to "too deep to serialise" is to say so. `encodeJsonSafely`, in
the same file, is the same two passes for the event log, which has nobody to refuse to: it never throws, and writes the
placeholder its caller describes.

**The depth caps differ by what the value is for.** `truncateResult` keeps 10 levels because what a step answered is
kept for a person to look at, in the run history, and bounded on purpose; `redactSecrets` keeps 50 because it is
protecting a stack rather than bounding a payload.

**A throwing getter throws in all but `truncateResult`**, whose output is the only record of what a step returned. No
value this app produces has such a getter — recorded rather than fixed, so that the reason is on the page rather than
rediscovered.

**Depth is the one column the data does not carry.** The caps are 10, 50 and none, so one input cannot ask all
five the same question; each pass's own spec covers its own cap.

## Adding a sixth

Add a row, and answer every column before writing the walk. The BigInt column is the warning: `JSON.stringify` refuses
one, and what is logged, or what a script answers, may hold one, so a pass that leaves the column undecided throws on
it.

Each pass asserts its own row, so a change shows up where it was made:
`packages/server/tests/transport/encoder.spec.ts`, `packages/tools/tests/commands/db-output.spec.ts`,
`packages/sdk/tests/runtime/bound-transport.spec.ts`, `packages/sdk/tests/utils/redact.spec.ts`,
`packages/sdk/tests/utils/truncate-result.spec.ts`.
