# Flow Runtime

How the app runs flows: the brain system, the machine each running flow and step is, trigger routing, schedules, run history, and when a flow completes.

## Vocabulary

| Term | Meaning |
| --- | --- |
| Flow blueprint | The persisted flow graph, authored in the flows UI or imported from DSL: trigger nodes, step nodes and edges. |
| Running flow | One execution of a blueprint, as an `@apackdev/state` machine. The root flow and every spawned subflow each get their own, named by the id of its flow RunNode. |
| Running step | One execution of a step node, as a machine its flow starts. |
| RunNode | The run history's record (`services.runHistory`) of a flow, a trigger event or a step execution, linked to the one it ran under by `parentId`. A kill or restart marks a session's running nodes `stopped` and keeps them; the history keeps 30 days of runs. |
| Event track | One fired trigger and the chain of steps that follows from it. |
| Trigger node | A `listener` or `schedule` node. Trigger nodes do not execute as steps. |
| Subflow step | A node whose step type declares `spawnsSubflow` (the `subflow` step): running it starts the flow it references. |

## The pieces

Files are in `packages/default-setup/src/features/brain/be/` unless a path says otherwise.

| File | Responsibility |
| --- | --- |
| `system.ts` | `brainSystem`: starts and stops the root flow, holds the running flows, routes events to them, pauses them, and answers what windows ask about runs. |
| `flow-system.ts` | `flowState`: one running flow. It takes trigger events, starts steps, reports the subflows to start, arms its schedules and decides when it completes. |
| `step-system.ts` | `stepState`: one running step. It calls the step's handler, records the result and reports it to its flow. |
| `execute-step.ts` | `executeStep`: runs the step type's registered runtime handler on the step's `StepInput`. A type no running pack provides fails the step. |
| `flow-completion.ts` | The completion rules. |
| `trigger-dedupe.ts` | Keeps one trigger node per track key and warns about the rest. |
| `services/scheduler.ts` | Cron arithmetic: when a schedule is next due, and how long to arm a timer for. It holds no timers. |
| `repository/index.ts` | Creates the RunNodes and reads the blueprint and the runs. |

`brainSystem` starts one `flowState` for each entry of its `flows` data, and a `flowState` starts one `stepState` for each entry of its `steps`: adding an entry starts the machine, and removing it stops the machine. Subflows are not nested inside the flow that spawned them. A flow asks for one with `SPAWN_SUBFLOW`, and the brain holds it beside the others.

## Brain lifecycle

The brain is `stopped` or `running`, and while running `active` or `paused`. It goes to `running` as the app starts.

1. Entering `running` looks for the flow with the root role. With no flows, or with flows but no root flow, the brain stops; the second is reported to the user, since the brain never picks a flow itself.
2. It creates the root flow's RunNode, a new one for each start (`rootRunId`), and starts the flow.
3. The flow registers its triggers' runtime hooks, which arm its schedules, and then raises `flow.entry`.
4. Once a window has connected, the root flow gets `client.ready`, once per run: at the first connection, or as it starts when a client has already connected.
5. `KILL_BRAIN` stops the brain. `RESTART_BRAIN` leaves `running` and enters it again. Replacing the app's data (`DATA_REPLACED`) stops it and does not restart it.

Leaving `running`, for whatever reason, stops the flows and their steps, disarms their schedules, and marks the RunNodes still active as `stopped`. When the root flow completes, the brain stops too.

## Subflows

A subflow step's node is a node of the parent's graph, and the flow it references is the blueprint to run. The child's triggers are read from the referenced flow, never from the step node.

The child's `flow.entry` event carries the step's mapped fields as its data. When the step inherits (`inherit`, stored as `propagateCtx`, on by default), they sit over the parent track's event data, and the child's entry track starts with the parent track's steps and last step.

When the child completes, the brain tells the parent flow with `SUBFLOW_COMPLETED`, and the parent continues its track as it would after a step. Subflows still running under a flow that completes are stopped with it.

## Trigger nodes

A flow reads its trigger nodes from its blueprint as it starts, one step type at a time (`stepRegistry.triggers()`), and keeps one per track key.

- A `listener` node hears its configured `eventType`.
- A `schedule` node hears `schedule.<node id>`, an event type only its own timer sends.

When an event reaches a flow, each trigger node of that type creates an event RunNode and starts the steps connected to it. A trigger with no steps after it is skipped.

## Event routing

`TRIGGER_BRAIN_EVENT` reaches the brain from anywhere in the app: `tell({ role: 'brain' }, …)`, `services.emitter.tell` from an action, and the `fire` step.

- With `targetFlowId`, the id of a flow RunNode, only that flow hears it. This is a local event.
- Without it, every running flow hears it. This is a global event.

What is local or global is the event, not the listener. A listener node also stores a `scope` (`entry`, `global` or `local`), which routing does not read. `fire` sends a local event by default, to the flow the step runs in, so a child subflow waiting on a listener does not hear its parent's local `fire`: it needs a global event, or one targeted at its own flow RunNode.

Windows get an `EVENT_PULSE` for each event the brain routes.

## Schedules

A schedule step registers itself through its trigger's `register` hook, and the flow arms a timer for the time the cron expression is next due. One timer never spans more than a minute (`MAX_ARM_DELAY_MS`): the app's clock stops while the computer sleeps, so a longer wait is made of short ones, each reading the time of day again. A schedule that came due during sleep fires within a minute of waking, once.

When it is due, the flow tells the brain `TRIGGER_BRAIN_EVENT` with `eventType: 'schedule.<node id>'` and its own id as `targetFlowId`, so a tick takes the same path as any other local event.

A schedule belongs to a running flow. The root flow's schedules run while the brain does; a subflow's run only while that subflow does.

## An event track

When a flow hears an event that matches one or more trigger nodes, for each of them it:

1. creates an event RunNode under the flow's, holding the event's payload;
2. creates the track's execution context;
3. starts every step connected to the trigger, in parallel;
4. records how many of the track's children are running.

Each child is a step machine, or a subflow the brain starts.

## A step

1. The flow creates the step's RunNode, under the event's or the previous step's, and starts the step.
2. The step calls `executeStep()`. The handler does its work and sends `COMPLETE` or `ERROR` to the actor it was given.
3. The step stores the result, marks the RunNode `completed` or `failed`, tells windows with `RUN_NODE_UPDATED`, and reports `STEP_COMPLETED` to its flow.

A step type declared with `waits` (`keep_alive`) stays running until something stops its flow. A step that ends after its flow was killed changes nothing: a RunNode that is no longer active is never written.

`killFlow` in the execution context's `runtime` kills a flow by its RunNode id. A step that kills its own flow and completes records its own result first.

## Continuing a track

When a child completes, the flow finds the next node of the same track:

- a result with `sourceHandle` continues from that branch;
- a result with `noMatch: true` ends the track, and so does a failed child;
- anything else follows the node's next edge.

A track whose last child has completed is finished, and its event RunNode is marked `completed`.

## Flow completion

| Path | When |
| --- | --- |
| Explicit | A child whose node is `final` completes. This completes the flow whatever its triggers. |
| Natural | Every track has finished and the flow has no persistent trigger. |

A failed child never completes the flow, and neither path runs for it.

`schedule` is the persistent trigger: its step type declares `persistent`. A flow with one stays running for later ticks, until a `final` step or a kill.

A flow with only listeners is finite. A subflow whose listener has not heard its event waits, although it has no entry track; it runs that one track and completes. It is a wait for one event, not a subscription.

When a flow completes, it stops what is still running under it, stores its result, marks its RunNode `completed`, tells windows, and reports `FLOW_COMPLETED` to the brain, which tells the parent flow or, for the root flow, stops.

## Pause and resume

While the brain is paused:

- events that reach the brain wait in its `eventQueue`, schedule ticks included;
- a flow that was about to start a next step keeps it in `pendingNextSteps`;
- a subflow started meanwhile starts paused, and its own `flow.entry` waits in its `pendingEvents`.

Steps already running carry on. Resuming starts the deferred steps, then replays the deferred events. Leaving `running` drops them all.

## What windows are told

Two events are a feed to every window: `RUN_NODE_SPAWNED` as a RunNode is created, and `RUN_NODE_UPDATED` as one finishes.

A window asks for the rest, and the brain answers it alone (the brain's `asks`): `REQUEST_SURFACE_DATA` for a run's
tree with the brain's state, `OPEN_RUN_NODE` and `GO_BACK_RUN_NODE` for a flow run's, and `GET_RUN_NODE_DETAILS` for
the details panel.

A run's tree:

```text
flow RunNode
  event RunNode
    step RunNode
    child flow RunNode
      event RunNode
        step RunNode
```

An event RunNode says which trigger it was (`triggerType`), and a schedule's carries its cron expression.

## What the DSL compiles to

Each track of the flow DSL becomes a trigger node and the step chains after it.

- `track.event` makes a listener node, and `track.schedule` a schedule node.
- The first track's trigger, when it is a listener, is the flow's entry event: it takes the `entry_event` role and the scope `entry`. Every later listener gets the scope `global`. A schedule takes neither.
- Each array of `exits` is an independent chain from the trigger.

A compiled flow runs as one authored in the UI does.
