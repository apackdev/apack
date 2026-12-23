/**
 * How a chain run puts a step's line on a terminal.
 *
 * Its own module because the chain's own file runs the chain on import: a spec that wants to check the columns
 * cannot load `chain.ts` without starting a six-minute build.
 */
import { covers } from '@apackdev/host/build/packages-built';
import { criticalPath } from './step-timing.ts';
import { UNREAD_STEP_SECONDS } from './step-durations.ts';
import type { SchedulableStep } from './chain-schedule.ts';

/**
 * How wide a step's name column is, in every row that has one.
 *
 * At least as wide as the longest step name, or `padEnd` does nothing for that one step and every column
 * measured from here is a character short for its row alone. That is not hypothetical: this was 26 against
 * `test:external-pack:contract`'s 27, so all three row shapes put their continuation lines one column left of
 * the reason above them — including the report this number was introduced to line up. A case holds it to the
 * longest name in the table, because the table is where new step names arrive.
 */
export const STEP_NAME_WIDTH = 30;

/**
 * Where each row's reason starts, composed from the one width rather than restated.
 *
 * Derived rather than literal, so widening the name column moves them together and a comment cannot go
 * stale against a number it only describes.
 */
export const REASON_COLUMN = STEP_NAME_WIDTH + 21; // verdict(7) ␣ marker(3) ␣ name ␣ time(6) + two spaces

/**
 * The one thing a row says about a step besides its name and its time: whether it needs the built app.
 *
 * Three characters, blank for a step that does not: the one fact about a step that changes how a run
 * behaves is whether it waits for `build:runtime`.
 */
export const marker = (needsApp: boolean): string => (needsApp ? 'app' : '   ');

/** The same, for `--dry`, which reports no time — so its reason starts where the time would have */
export const DRY_REASON_COLUMN = STEP_NAME_WIDTH + 13;

/** The terminal's width, or a width worth wrapping to when the output is a pipe or a CI log */
export const terminalWidth = (): number => process.stdout.columns ?? 100;

/**
 * `text` with its continuation lines indented to `column`, so a reason too long for the row reads as part of it.
 *
 * Without this a reason wraps to column 0, where it looks like another step's line and pulls the eye off the
 * columns above and below — which is what `packages:ensure`'s hundred-and-eighty-character reason did to every
 * run that printed it.
 *
 * Words are kept whole; one longer than the room available takes its own line rather than being cut, because a
 * truncated path or flag is worse than a ragged edge.
 */
export function wrapAt(column: number, text: string, width = terminalWidth()): string {
  const room = Math.max(20, width - column);
  if (text.length <= room) return text;
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line === '') line = word;
    else if (line.length + 1 + word.length <= room) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line !== '') lines.push(line);
  return lines.join(`\n${' '.repeat(column)}`);
}

/**
 * The line where a step is declared, for a run that wants to point at the reasoning rather than repeat it.
 *
 * A step's name is unique in the table, so the first line naming it is its declaration — and a reader who lands
 * there has the `neverCachedBecause` sentence and, above it, the comment that argues for it, which is where the
 * rationale actually lives. Undefined when the name is not found, so a rename degrades to no pointer rather than
 * to a wrong one.
 *
 * **Two steps are not written out, they are generated**, with a template-literal name — so a search for the
 * quoted form misses them and the right answer is the generator, which is where their reasoning sits anyway.
 * Hence the second pass: a `name: ` whose backtick-quoted prefix this step's name starts with.
 *
 * **That pass takes the longest matching prefix, and refuses a tie.** A prefix match is not a lookup: a second
 * generator writing `` name: `test:${…}` `` would prefix every `test:*` step, and first-match would then point
 * `test:unit:host` at it with the same confidence as at its own template. Most specific wins, as Node matches a
 * subpath pattern; two equally specific candidates are ambiguous and answer nothing, because a caller that
 * takes `undefined` prints no pointer, which is the better of the two wrong answers. Only one template exists
 * today, so the case that watches this is a written table in `chain-output.spec.ts` rather than the real one.
 */
export function declaredAt(source: string, name: string): number | undefined {
  const lines = source.split('\n');
  const written = lines.findIndex((line) => line.includes(`name: '${name}'`));
  if (written !== -1) return written + 1;
  let best: { at: number; prefix: string } | undefined;
  let ambiguous = false;
  for (const [at, line] of lines.entries()) {
    const prefix = /name: `([^$`]*)/.exec(line)?.[1];
    if (prefix === undefined || prefix.length === 0 || !name.startsWith(prefix)) continue;
    if (best === undefined || prefix.length > best.prefix.length) {
      best = { at, prefix };
      ambiguous = false;
    } else if (prefix.length === best.prefix.length) {
      ambiguous = true;
    }
  }
  return best === undefined || ambiguous ? undefined : best.at + 1;
}

/**
 * What a run says about why a step ran, against what `--dry` says.
 *
 * A step that is never cached carries a sentence explaining the design choice, and that sentence is the same on
 * every run — the longest text on the screen and the least specific to the run in front of you. So a run reports
 * the verdict and *where the reasoning is*, `--dry` prints it in full, and the argument itself stays in the
 * comment above the step, which is the only copy of it.
 */
export const briefly = (reason: string, where?: string): string =>
  reason.startsWith('never cached:') ? `never cached${where === undefined ? '' : ` — ${where}`}` : reason;

/**
 * `text` cut to the room left on its line, with an ellipsis where it was cut.
 *
 * For a list whose job is to be scanned — the slowest tests in a suite, so the next person profiling it has them
 * without instrumenting anything. Wrapping those keeps every word and costs three lines each on a narrow
 * terminal, which buries the run; the name that identifies a test is at its front, and its whole name is in the
 * suite's own output.
 */
export function oneLine(column: number, text: string, width = terminalWidth()): string {
  const room = Math.max(20, width - column);
  return text.length <= room ? text : `${text.slice(0, room - 1).trimEnd()}…`;
}

/**
 * Where a step's time ends, so a line beneath it can put a time in the same column.
 *
 * The same number as `DRY_REASON_COLUMN` and not the same thing: both sit immediately after the name, one
 * holding a time and one a reason. Derived separately so that stays true if either row changes.
 */
export const TIME_COLUMN = STEP_NAME_WIDTH + 13;

/**
 * Secondary text, dimmed on a terminal and left alone anywhere else.
 *
 * What a run is *for* is the steps that ran: what they cost, and why. The steps that did not, and the slow tests
 * inside the ones that did, are context — worth having on the screen and not worth the same weight as the rows
 * they sit among.
 */
export const dim = (text: string): string => (process.stdout.isTTY ? `\u001B[2m${text}\u001B[22m` : text);

/**
 * The step whose declared `outputs` hold `file`, when one does.
 *
 * A step that passes and is immediately stale was written into while it ran, and the first question is by whom.
 * When the file sits in another step's declared outputs the answer is that step and the fix is an ordering or a
 * narrower input; when it sits in nobody's, the write is undeclared, which is the case the advice is for.
 */
export const writerOf = (
  file: string,
  steps: readonly { readonly name: string; readonly outputs?: readonly string[] }[],
): string | undefined => steps.find((step) => (step.outputs ?? []).some((out) => covers(out, file)))?.name;

/**
 * Where a change sits relative to the run that stamped the inputs — inside it, or after it finished.
 *
 * The two are different problems. Inside means something ran beside this step and wrote where it reads, which is
 * an ordering or a declaration to fix; after means the tree has moved on since, which is usually you. The
 * brackets are the run's own (`takenAt`, `builtAt` on its stamp), so this places a change without the reporter
 * keeping a second reading of when anything started.
 *
 * There is a third answer, and it is the honest one for a case the first two cannot describe: a file whose bytes
 * differ from the stamp but whose mtime predates `takenAt` has not been placed at all, because the stamp recorded
 * that content at `takenAt` and so the timestamp is not telling the truth — something restored it (`cp -p`, an
 * archive, a deliberate `utimes`). Claiming "while it ran" there invents a window the mtime cannot support, which
 * is the same mistake as reading an mtime as a cause: what the file did is known from the digests, and when it
 * did it is not.
 */
/**
 * Whether a step's pass establishes anything, given what moved under its inputs.
 *
 * **Only `'while it ran'` counts**, and the other three readings are each a reason not to fail. `'since it
 * ran'` is the ordinary cache miss `willNotCache` was written for — the next run pays and nothing is wrong.
 * `'though its mtime predates the run'` cannot be placed at all, and `whenChanged`'s own doc argues that
 * claiming a window the mtime will not support is the mistake this report was rebuilt to stop making. `''` is
 * a stamp with no brackets to compare against, which is a diagnosis missing rather than a fact found.
 *
 * So the predicate is narrow on purpose: a chain that failed on any of the four would go red for an edit made
 * deliberately while a long run finished, which is the way to teach a reader to ignore it.
 */
export const movedWhileItRan = (files: readonly { readonly when: ReturnType<typeof whenChanged> }[]): boolean =>
  files.some(({ when }) => when === 'while it ran');

/**
 * What the chain says about the steps whose inputs moved mid-run — printed whether or not it fails the run,
 * because a reader who is not told reads the step's `ok` as a pass. `--strict` chooses whether the chain
 * stops a merge over it, and the line says so where it does not.
 */
export function voidedLine(voided: readonly string[], strict: boolean): string {
  const one = voided.length === 1;
  const subject = one ? `${voided[0]}'s result does not` : `${voided.length} steps' results do not`;
  const they = one ? 'it' : 'they';
  return (
    `  ${subject} describe this tree: ${they} read files that changed while ${they} ran.`
    + `${strict ? '' : ' --strict fails the run on this.'}`
  );
}

export const whenChanged = (
  mtimeMs: number | undefined,
  ranFrom: number | undefined,
  ranUntil: number | undefined,
): '' | 'while it ran' | 'since it ran' | 'though its mtime predates the run' =>
  mtimeMs === undefined || ranFrom === undefined || ranUntil === undefined
    ? ''
    : mtimeMs < ranFrom
      ? 'though its mtime predates the run'
      : mtimeMs <= ranUntil
        ? 'while it ran'
        : 'since it ran';

/**
 * The recorded inputs whose bytes did not change and which were written inside the run's own window.
 *
 * Something rewrote them identically — a test that edits a file and puts it back, a build whose emit is
 * deterministic. None of it made the step stale, which is why these are counted rather than named as causes.
 *
 * It can only undercount, and that is a property of mtime rather than a gap to close: mtime records the *last*
 * write, so a file rewritten identically during the run and touched again afterwards is placed after the window
 * and left out. Measured, not reasoned: a rewriter left running past `typecheck`'s window produced exactly that,
 * and the report was right to say nothing. What must never happen is the other direction, a file counted here
 * that did change — and it cannot, because `differing` comes from the digests.
 */
export function identicalRewrites(found: {
  readonly recorded: readonly string[];
  readonly differing: ReadonlySet<string>;
  readonly mtimeOf: (file: string) => number | undefined;
  readonly from: number | undefined;
  readonly until: number | undefined;
}): string[] {
  const { recorded, differing, mtimeOf, from, until } = found;
  if (from === undefined || until === undefined) return [];
  return recorded
    .filter((file) => !differing.has(file))
    .filter((file) => {
      const mtime = mtimeOf(file);
      return mtime !== undefined && mtime >= from && mtime <= until;
    })
    .sort();
}

/** One input that differs from what the run recorded */
export interface ChangedInput {
  readonly file: string;
  readonly how: 'changed' | 'added' | 'removed';
  /** Whatever `whenChanged` answered, taken from it so a new answer cannot fail to reach the line it prints */
  readonly when: ReturnType<typeof whenChanged>;
  /** The step whose declared `outputs` hold it, from `writerOf` */
  readonly writer?: string;
}

/** How many files a report names before it counts the rest */
export const CHANGED_CAP = 5;

/**
 * What to print under a step that passed and is already stale, given the diff against its own stamp.
 *
 * Every line here is something the stamp can prove. Files whose mtime moved would be a superset — a rewrite
 * with the same bytes would be named as a cause — so a rewrite that changed nothing is a footnote: a tree
 * being written during every run is worth knowing and is not why anything re-ran.
 *
 * A declared-set change prints instead of files rather than beside them: gaining a watched path makes a unit
 * stale before a byte moves, and a file list for that cause is empty and reads as a contradiction.
 *
 * It renders the whole block, name row included, because the first finding shares that row — a step with one
 * changed file is two lines of screen rather than three, and this report usually names one or two of each. The
 * verdict is not on the row at all: it is the same sentence for every step here (`INPUTS_CHANGED` is the only
 * one a step that just passed can have), so the header says it once and `reason` carries the exception.
 */
export function staleLines(found: {
  readonly name: string;
  /** How wide the name column is, from the names in *this* report rather than the whole table */
  readonly nameWidth: number;
  /** Printed in place of the findings when the verdict is not the ordinary `INPUTS_CHANGED` */
  readonly reason?: string;
  readonly gained: readonly string[];
  readonly lost: readonly string[];
  readonly files: readonly ChangedInput[];
  readonly identical: readonly string[];
  /**
   * Why the stamp could not be diffed, where it could not — the reason its reader gave, never a second copy
   * of one.
   *
   * **Required rather than optional, `undefined` and all.** A caller with nothing to put here is one that has
   * not read the stamp, and the answer this falls back to is "it was readable" — so an omission prints
   * *nothing under its inputs differs now* over a record nobody could read, which is the wrong half of the
   * only two states this row exists for. Optional, that is a field a new caller forgets; required, it is a
   * compile error at the one site that has the answer.
   */
  readonly undiffable: string | undefined;
  readonly cap?: number;
}): string[] {
  const { name, nameWidth, reason, gained, lost, files, identical, undiffable, cap = CHANGED_CAP } = found;
  const head = `  ${name.padEnd(nameWidth)}  `;
  const under = ' '.repeat(head.length);
  const more = (count: number) => (count > cap ? [dim(`and ${count - cap} more`)] : []);
  const shown = files.slice(0, cap);
  // Each path padded to the widest one this step names, so the qualifiers form a column to scan down
  const column = Math.max(0, ...shown.map(({ file }) => file.length));
  const declared = [...gained.map((one) => `+${one}`), ...lost.map((one) => `-${one}`)];

  const rows =
    reason !== undefined
      ? [reason]
      : declared.length > 0
        ? [`its declared inputs moved: ${declared.slice(0, cap).join(', ')}`, ...more(declared.length)]
        : [
            // The path is undimmed because it is the thing to act on; when and whose it is are the qualifiers
            ...shown.map(
              ({ file, how, when, writer }) =>
                file.padEnd(column)
                + dim(`  ${how}${when === '' ? '' : ` ${when}`}${writer === undefined ? '' : `, ${writer}'s declared output`}`),
            ),
            ...more(files.length),
          ];
  // One guard over two states neither of which the chain can produce, kept because the alternative is worse
  // than either: with no rows the step's own name never prints, and it vanishes from a report about it. A
  // stamp that cannot be diffed cannot explain itself, and a stale verdict from a sweep cannot disagree with
  // the diff taken from that same sweep — so if this ever prints, the caller is not the one it was written for.
  //
  // The unreadable half arrives as the message its reader produced rather than being worded again here: that
  // sentence was written out in three files, and the two copies outside `diffableStamp` could drift from it
  // with nothing to notice — this row held one of them.
  if (rows.length === 0) {
    rows.push(dim(undiffable ?? 'nothing under its inputs differs now'));
  }
  if (identical.length > 0) {
    // A note, not another row: it is the one line here that is explicitly not a cause, and it read as one.
    // It names the file, because the name is the whole of what it has to say — a count answers nothing and
    // leaves the reader with the question the note exists to pre-empt, which is the chase it was written after.
    const rest = identical.length - 1;
    // `touched` in its exact sense: the mtime moved and the bytes did not, which is what put this file here
    rows.push(dim(`· ${identical[0]}${rest > 0 ? ` and ${rest} more` : ''} — touched during the run, not changed`));
  }
  return rows.map((row, index) => (index === 0 ? head : under) + row);
}

/**
 * A budget as every message here names it.
 *
 * One spelling, because the two functions below had two: they named the same unit with opposite plural
 * idioms for the same branch (`n > 1 ? 's' : ''` against `n === 1 ? '' : 's'`), which is the shape a third
 * reader copies from whichever they met first.
 */
export const cores = (budget: number): string => (budget === 1 ? '1 core' : `a ${budget}-core budget`);

/**
 * What a failing step cost, against what it usually costs here (`step-durations.ts`). An ordinary failure
 * otherwise says only its exit code, and a reader then has to find out by hand that it was not killed.
 *
 * Past double its usual cost it names the run that tells contention from a defect, because sharing the
 * machine has been measured to change what a suite reports.
 */
export function howLong(usually: number | undefined, ms: number, budget: number): string {
  if (usually === undefined) return '';
  const where = ` after ${(ms / 1000).toFixed(1)}s, against ${usually}s usually on ${cores(budget)}`;
  return ms / 1000 > usually * 2 ? `${where}\n  — over twice its usual cost; try \`npm run chain -- --cores 1\`` : where;
}

/**
 * How much shortening each step on the critical path could *possibly* buy — which is the question
 * "what should I make faster" actually wants, and not the one a duration answers.
 *
 * A step's saving is capped by the second-longest path, so a long step on a dense graph is worth almost
 * nothing: measured 2026-10-06, `test:packaged-authoring:author` is 95s of a 118s path and making it
 * **free** buys 19s, because another route sits at 99s. Three proposals in one day were sized by reading a
 * duration and each was bounded by a path nobody had computed — the pack pool (0s, off the path), the
 * integration pool (0s cold), the renderer's vite build (0s). This is the line that answers them before
 * anyone spends a day.
 *
 * **Only a step on the path is asked**, because zeroing one off it cannot shorten the longest route — so
 * this is as many `criticalPath` calls as the path is long, three today, and not one per step.
 *
 * Silent where the path is a single step, as `criticalPathLine` is: there is no competing route to be
 * bounded by, so the step's own duration is the answer and its line already said it.
 */
export function pathSavingsLine(steps: readonly SchedulableStep[]): string {
  const base = criticalPath(steps);
  if (base.names.length < 2) return '';
  const freed = (name: string): number => criticalPath(steps.map((step) => (step.name === name ? { ...step, seconds: 0 } : step))).seconds;
  const buys = base.names
    .map((name) => ({ name, saving: base.seconds - freed(name) }))
    .filter(({ saving }) => saving > 0)
    .sort((a, b) => b.saving - a.saving);
  if (buys.length === 0) return '';
  return `the most any one can buy: ${buys.map(({ name, saving }) => `${name} ${saving}s`).join(', ')}`;
}

/**
 * The longest chain of steps a run has to wait through, as a line — and the answer to "which step is
 * worth making faster".
 *
 * **Printed for a plan as well as for a run, which is the point.** A step off this path runs inside the
 * shadow of the ones on it, so its own duration is not a saving, and a step's duration alone cannot say
 * which it is. `--dry` gives the planned run's path and `--dry --all` the cold chain's, since `--all` plans
 * every step.
 *
 * `source` separates the two numbers: a run has measured each step, a plan has this machine's recent
 * readings, and `unread` counts the plan's steps with none, which took `UNREAD_STEP_SECONDS`.
 *
 * Empty for a path of one step, where the step's own line already said what it cost.
 */
export function criticalPathLine(steps: readonly SchedulableStep[], source: 'recorded' | 'measured', unread = 0): string {
  const path = criticalPath(steps);
  if (path.names.length < 2) return '';
  const seconds = Math.round(path.seconds * 10) / 10;
  const assumed = unread === 0 ? '' : `; ${unread} of ${steps.length} steps have no reading here and count as ${UNREAD_STEP_SECONDS}s`;
  return `critical path ${seconds}s${source === 'recorded' ? ` from recent runs${assumed}` : ''} (${path.names.join(' -> ')})`;
}
