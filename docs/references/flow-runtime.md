# How flows run

A flow is what starts it (`triggers`) and the steps each start then takes. It is plain data, the same for one a pack
ships and one a person made (`packages/sdk/src/define/flow.ts`). The files here are in
`packages/default-setup/src/features/flows/` unless a path says otherwise.

| File | What it does |
|---|---|
| `be/system.ts` | The feature's machine. It makes the engine, tells it which flows there are and what happens, and keeps what flows have to tell the person |
| `run/engine.ts` | Starts runs: on an event, on a schedule, by hand. It holds the runs that are going on and what waits for them |
| `run/runner.ts` | One run, step after step |
| `run/steps.ts` | What a step does: runs an action, asks a model, runs what a pack added |
| `run/conditions.ts` | Whether a branch is taken |
| `run/scheduler.ts` | The clock of schedules |
| `run/history.ts` | What a run writes as it goes, and the views of it |
| `find.ts`, `model/items.ts` | Every flow there is: those the running packs ship, under what the person made of them |

## What starts a flow

- **An event**, by its name. A feature says what it sends in `flowEvents`, and sends it with `emitFlowEvent`, which
  waits until the write it is said in is committed. A script sends one with `services.flows.emit(name, payload)`, to all
  flows or to one, and it waits in the same way. Every flow that is on and has a trigger for it starts. `app.started`
  comes once for each start of the app, when its first window is open.
- **A schedule**, a cron expression in the computer's own time zone. `$.event` is then `{ at, date, time }`: the moment
  as a number, the day (`2026-12-23`) and the time of day (`09:00`). The clock looks at least once a minute, since a
  timer stands still while the computer sleeps. One that came several times during sleep starts the flow once, on
  waking.
- **A person**, by Run now, or **another flow**, by a `run-flow` step. Both work for a flow that is off. Where a step
  reads the event, the person is asked what it carries. They are offered the event of that trigger's last run or, before
  there was one, an example about the rows that were changed last (`eventToTry`, `run/history.ts`).

A trigger that fires while a run it started is still going on does what its `overlap` says: waits its turn (`queue`,
unless said otherwise), is dropped (`skip`), or runs beside it (`parallel`).

## What a run does

A run has the flow as it was when it began, whatever is saved meanwhile. It takes the steps of its trigger one after the
other, and each step reads what came before it:

| Path | |
|---|---|
| `$.event` | What the event that started the run carries. Each run has a copy of its own |
| `$.steps.<id>` | The result of a step |
| `$.last` | The result of the step before. After a branch, of the last step in it |
| `$.flow` | The `id` and `label` of the flow |

- **A branch** takes the steps of the first condition that holds, or of `else`, and the run goes on after it either way.
  A condition that says nothing doesn't hold.
- **A `run-flow` step** waits for that flow, and its result is that flow's last. The run is part of this one in the
  history.
- **A step that fails ends the run**, which failed for the reason the step gives. With `onError: 'continue'` its result
  is `{ error }`, and the run goes on.
- A step of a pack that is off or gone fails and says so.

## What ends or holds one

| When | What happens |
|---|---|
| A person stops a run | It ends at once, whatever its step is doing. What the step answers after that is nobody's |
| A flow is turned off | Its run goes on to its end. What waited for it is dropped |
| A flow is deleted, or goes with its pack | Its runs end |
| All flows are paused, a setting | Each run is held before its next step, and events wait. A schedule that comes meanwhile is missed |
| The app's data is replaced | Every run ends |
| The app closes | Every run ends. One it left behind is marked stopped at the next start, and is not taken up again |

What keeps flows from going round for ever, and from filling the memory (`run/engine.ts`, `run/runner.ts`):

- **A run starts none of the triggers that led to it.** A flow that adds a page whenever one is created adds one, and
  two flows that start each other run once each.
- **What comes of a run that is over counts as new**, for ten runs of a trigger in a row at most. It may be a call that
  nobody waited for, or the word of a program that the run was the first to need, such as an agent's server, which goes
  on working for the person.
- A trigger has at most 100 events waiting, or 100 runs beside each other. Flows run each other at most 10 deep.

The log names the event that one of these kept from a trigger.

## What the person is told

A run that started by itself and failed, and what a script says with `services.flows.notify(title, text)`, are in the
app's list of what needs them (`offers.ts`, `model/notices.ts`) until they have looked at the run it came from. The
first is an `error` there. The second asks nothing of them and has a reason of its own, `notice`. A trigger that fails
again is there once, with what went wrong last. A flow that is turned off or deleted takes its failures out of the list.
The list isn't kept: after a restart the history has the run, and nothing asks for attention.

## The history

A run writes itself into the run history (`services.runHistory`, a database of its own) as it goes: the run with what
started it, each step under it with what it was given, what it said on the way, its result and why it failed. One that a
person began has the event it was run as if it had come, with `isByHand` beside the event's name, and the screens say
"Run manually" of it. A `run-flow` step has the other flow's run under it, which they call "Run by another flow". What is
too long is cut, and says so. Runs are kept for 30 days (`packages/host/src/services/run-history.ts`). The screens
read it by views, so an open run is shown as it goes on.

What a run did stays when a write that it made is undone, so nothing of it is written inside a unit of the app's data:
the history refuses that (`WriteInsideUnitError`). What is told in a unit waits for it to commit, and goes with it when
it is undone: an event then starts no run, and what a step says of how far it is isn't recorded. Run now is an `async`
command, which runs in no unit, and answers once the run is in the history.

## Shipped flows

The app comes with three as examples (`packages/default-setup/src/flows/`), each off and each made of steps that a
person can put together in the editor. What they do with rows, pages and agents are the actions the app comes with
(`packages/default-setup/src/scripts/`).

A shipped flow is code and has no row until a person turns it on or changes it. The row keeps the document it was made
from (`overrides`). While the two are the same, what the pack ships goes on being what runs, in its next version too.
Once they differ the flow is the person's, and can be put back to what the pack ships. Every save carries the revision
it was made from: a flow somebody else changed meanwhile is refused, and nothing is lost.
