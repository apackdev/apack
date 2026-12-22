# Brain backend

How the brain runs flows. Files are relative to `features/brain/be/`.

## Layout

```
be/
├── system.ts               # The brain system: starts/stops the root flow, routes TRIGGER_BRAIN_EVENT, pause and inspect toggles
├── flow-system.ts          # flowState: one running flow (root or subflow), the steps it runs and its schedules
├── step-system.ts          # stepState: one running step, which calls executeStep and stores the result
├── flow-completion.ts      # When a flow completes (isPersistentTriggerFlow, shouldCompleteFlow)
├── contract.ts             # What the brain receives, sends and answers
├── trigger-dedupe.ts       # Keeps one trigger node per track key as a flow starts, warning about the rest
├── execute-step.ts         # executeStep(): runs a step's registered runtime handler on its StepInput
├── step-input.ts           # prepareStepInput(): a step's settings and params, with its field mappings resolved from the event and earlier steps
├── repository/
│   └── index.ts            # brainQueries/brainCommands: each run's flow, event and step nodes and their results, in `services.runHistory` (which caps values with `truncateResult`)
├── services/
│   └── scheduler.ts        # Pure cron calculation helpers (`nextScheduleAt`, `armDelayFor`) used by `flow-system.ts` arms
├── types.ts
└── utils/
    └── brain-inspect.ts    # brainLogger; its debug messages follow the `brain` debug toggle the brain system sets
```

`utils/prompt-context-example.md` is a separate note on prompts that call other prompts. How a run behaves in full
(subflows, schedules, pausing, completion) is in [the flow runtime reference](../../../../../../../docs/references/flow-runtime.md).

## How a flow runs

1. The brain system runs the flow with the root role (`repository.flowsQueries.rootFlow()`). With flows but no root flow it stays stopped and reports why.
2. It creates the flow's RunNode and adds the flow to its `flows`, which starts a `flowState` under that RunNode's id. The flow hears the event types of its trigger nodes.
3. An event starts a track: a `stepState` for each step, and, for a subflow, another entry in the brain's `flows`. `RUN_NODE_SPAWNED` and `RUN_NODE_UPDATED` tell the brain surface as RunNodes start and change status.
4. A step calls `executeStep()`, which runs the handler of the step type's accepted binding. A type no running pack provides fails the step. An async handler's rejection is reported with `reportError` (with `step` context) and fails the step.
5. Step results and run node attributes pass through `truncateResult` as the run history stores them (`services.runHistory`'s `start` and `update`).

## Adding a node type

Node types are steps, not brain code. Declare a step under `extensions.steps` in `apack.json`: inline node and frontend data, explicit build/runtime bindings and a types module. See the "Flow steps" section of `packages/default-setup/CLAUDE.md`.
