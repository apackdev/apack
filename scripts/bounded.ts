/**
 * Runs a command under a wall-clock budget: `node scripts/bounded.ts <class> <command> [args...]`.
 *
 * For the npm scripts that invoke a shell script directly. The chain kills a step's process group when it
 * overruns, so a script run *through the chain* is already bounded; the direct run is the one people and agents
 * use, and this is its bound.
 *
 * The budget is a class of the ladder (`step-budgets.ts`), never a number of seconds, which would be one machine's
 * deadline. It is written at the call site, in `package.json`, beside what it bounds, and a step and the script it
 * runs name the same class (`chain-graph.spec.ts`). In a chain run the chain's own bound starts first and reports the
 * step by name, so this one never fires there.
 */
import { boundedSpawn } from './lib/bounded-spawn.ts';
// The ladder's own machine, for the kill message: without it this path cannot tell this box from a slower
// one, which is the whole reason the machine is a separate argument from the cost
import { BUDGET_CLASSES, whyKilled, budgetMsFor, type BudgetClass } from './lib/step-budgets.ts';

const [className, command, ...args] = process.argv.slice(2);

if (!command || className === undefined) {
  process.stderr.write(`usage: node scripts/bounded.ts <${BUDGET_CLASSES.join('|')}> <command> [args...]\n`);
  process.exitCode = 2;
} else {
  // Refuses an unknown class rather than defaulting to one: a budget is a ceiling, so a confident wrong
  // answer is the permissive one (`step-budgets.ts`, after `sizeOf`)
  const budgetMs = budgetMsFor(className);
  const { code, timedOut, stalled } = await boundedSpawn(command, args, budgetMs, { stream: true });
  if (timedOut) {
    // Its own line on stderr: the command's own output ended mid-sentence, so say why. This path has a class
    // and an argv and no step record, so it reports no recorded cost.
    process.stderr.write(
      `\n${whyKilled({
        what: `${command} ${args.join(' ')}`,
        budget: className as BudgetClass,
        stalled,
      })}\n`,
    );
  }
  // Not process.exit(): it would drop whatever the child's inherited stdio has still to flush
  process.exitCode = code;
}
