# Track Layout System

Status: **pointless** since 2026-12-23. A flow is a column of steps now, a branch's paths beside each other in it, and the
page lays them out itself: `packages/default-setup/src/features/flows/fe/editor`. The canvas, its nodes and handles, and
ELK are gone. What follows is as it stood then.

How the flow canvas positions nodes using ELK's layered layout algorithm.

## Vocabulary

| Term | Definition |
|------|-----------|
| **Trigger** | An entry-point node that waits for an event (`listener`) or a time (`schedule`). Has no input port. Has one or more **exits** on its right side. Every track begins with exactly one trigger. |
| **Step** | Any other node (action, transform, query, switch, fire, etc.) that does work. Steps have an input port on the left and (usually) an output port on the right. |
| **Track** | A trigger followed by a chain of steps connected by edges. A track is a self-contained horizontal sequence: `Trigger → Step → Step → …` |
| **Exit** | A named output handle on a trigger (e.g. exit-0, exit-1, exit-2). Each exit can connect to a different downstream step, creating branching paths from a single trigger. |
| **Edge** | A directed connection from one node's output handle to another node's input handle. Edges carry a `sourceHandle` identifier (e.g. `exit-0`, `branch-1`) when the source has multiple outputs. |
| **Port** | The ELK-side representation of a handle. Each edge references a source port and a target port by ID. An edge whose port ID matches no port declared on the node is left out of the layout. |
| **Component** | A connected subgraph. Nodes that share no edges with each other belong to different components. Each track (after removing edges that target a trigger) forms its own component. |
| **Switch** | A branching node with multiple output handles (branch-0, branch-1, …), one per condition. Similar to a trigger's exits but for conditional routing mid-track. |
| **Fire** | A terminal node with an input but no output. Ends a track. |

## Visual structure

```
 ┌──────────────┐       ┌──────┐       ┌──────┐
 │  Trigger A   │──────▶│ Step │──────▶│ Step │
 └──────────────┘       └──────┘       └──────┘

 ┌──────────────┐       ┌──────┐
 │  Trigger B   │─exit0▶│ Step │
 │              │       └──────┘
 │   exit0      │
 │   exit1      │       ┌──────┐
 │   exit2      │─exit2▶│ Step │
 └──────────────┘       └──────┘
```

- **Tracks stack vertically** (top to bottom), separated by a gap.
- **Steps within a track flow horizontally** (left to right).
- A trigger with multiple exits may fan out to different steps, but all belong to the same track.

## Key files

`packages/apack-ui/src/components/node-dimensions.ts`

- Defines `NODE_DIMENSIONS` constants (shared between Vue components and layout engine) and a `NodeLayoutDescriptor` interface with `getHeight`, `getPorts`, and `hasInput`.
- `getDescriptor(nodeType)` answers the descriptor of a node type: `triggerDescriptor` for a trigger and `defaultDescriptor` for anything else, each overridden by the `fe.layout` its step type declares in `apack.json` (`getHeight`, `getPorts`, `hasInput`, `usesExitCount`). `switch` and `fire` declare one, in `packages/default-setup/src/extensions/steps/<type>/layout.ts`.
- **`computeExitCount(nodeId, edges)`** — returns the exit count for a node by scanning edges for the highest `exit-N` handle index. Returns `undefined` if none found.
- **`computeMaxBottom(nodes, positions, edges)`** — returns the maximum bottom y-coordinate across all nodes, using descriptor-based heights. Use this instead of manually iterating nodes and adding `LAYOUT_CONFIG.nodeHeight`.

`packages/default-setup/src/features/flows/fe/canvas/layout-utils.ts`

- **`buildElkGraph`** — translates app nodes/edges into an ELK graph. Delegates height and port logic to descriptors via `getDescriptor()`.
- **`calculateLayoutAsync`** — orchestrates the full layout pipeline and returns final positions.
- **`parseHandleIndex`** / **`buildPortId`** — helpers for handle string parsing and port ID construction.

## Layout pipeline (`calculateLayoutAsync`)

`partitionIntoComponents` does the first three.

1. **Pre-compute trigger exit counts** from all edges (before any filtering). For each trigger, find the highest exit index referenced by its outgoing edges. This must use the full edge set so that port declarations reflect the trigger's true exit count.
2. **Filter edges** — remove edges that target trigger nodes, which have no input port.
3. **Detect connected components** via BFS on filtered edges. Each component is typically one track.
4. **Build ELK graph per component** via `buildElkGraph`, passing in the pre-computed exit counts.
5. **Layout each component** independently with ELK.
6. **Stack components vertically** — each component is offset below the previous one, separated by `chainGap`.
7. **Return** the final position map.

If ELK throws, the fallback places nodes in a horizontal row: `{ x: i * 200, y: 0 }`.

## Port ID contract

For the layout to work, **every edge's source/target port ID must exactly match a port declared on its node**. A mismatched edge is left out of the layout.

Port naming conventions:

| Port type | ID format |
|-----------|-----------|
| Standard input | `{nodeId}-in` |
| Standard output | `{nodeId}-out` |
| Trigger exit | `{nodeId}-out-exit-{N}` |
| Switch branch | `{nodeId}-out-branch-{N}` |
| Trigger fallback output | `{nodeId}-out` |
| Trigger input | *(none — triggers are entry points)* |
| Fire output | *(none — fire nodes are terminal)* |

An edge with `sourceHandle: "exit-0"` gets mapped to port `{nodeId}-out-exit-0`. If the node only declares port `{nodeId}-out` (the generic fallback), there's a mismatch and the edge is dropped.

When a trigger node has no connected exit edges (`exitCount` undefined), it gets a single default `{nodeId}-out` port — same as a regular node's output. This ensures edges referencing the generic output still resolve rather than causing an ELK port mismatch.

## Keeping edges and ports in sync

An edge that references a port ID its source or target node doesn't declare is a **port mismatch**. `buildElkGraph` drops it before ELK sees it, so its nodes are laid out as if they were not connected.

### How mismatches happen

Any code path that creates an edge must set `sourceHandle` to a value that the source node's descriptor will actually declare as a port. Mismatches typically occur when:

1. **A node type has indexed output ports** (e.g. `branch-N` for switch, `exit-N` for a trigger) but the edge-creation code leaves `sourceHandle` undefined. This produces the generic port `{nodeId}-out`, which the descriptor doesn't declare — it only declares `{nodeId}-out-branch-0`, `{nodeId}-out-branch-1`, etc.

2. **A stored edge has a handle its node doesn't declare.** It is wrong on every load until it is reconnected or removed.

### Prevention pattern

When programmatically creating edges from a node with indexed ports, always resolve the correct handle: the next `exit-N` for a trigger, and the next `<prefix>-N` for a step type that declares `fe.handlePrefix` in `apack.json` (`branch` for `switch`).

The index is one past the highest that source's edges use. The flows surface's `NODE.CREATE` and `NODE.CREATE_CONNECTED` handlers do this, with `nextHandleIndex()` for a declared prefix (`packages/default-setup/src/features/flows/fe/state.ts`).

### Safety net: port validation in `buildElkGraph`

`buildElkGraph` filters out any edge whose source or target port isn't declared before passing edges to ELK, which throws on a port it can't resolve and would leave every node in the horizontal fallback row. The dropped edge doesn't influence the layout, so the code that made it is still what to fix.

### Checklist for adding new multi-output node types

When introducing a node type with multiple output handles:

1. **Layout** — declare `fe.layout.getPorts` for the step in `apack.json`, naming a function that returns every `{nodeId}-out-{handle}` port, and `getHeight` if its height depends on the node.
2. **Handle prefix** — declare `fe.handlePrefix`, which is what gives a new edge from the node its indexed handle.
3. **Verify** — select the new node type, create a step from the palette, and confirm the edge has the correct handle and layout is correct.

## Handle reindexing

When a handle is inserted or removed (e.g. adding a branch to a switch node, or removing an exit from a trigger), existing edges that reference higher-indexed handles must be shifted so they continue pointing at the correct handle.

1. **The canvas sends** `HANDLE.REINDEX` with `{ nodeId, prefix, index, direction }` — where `prefix` is `'exit'` or `'branch'`, `index` is the insertion/removal point, and `direction` is `1` (insert, shift up) or `-1` (remove, shift down).
2. **The surface's handler** calls `reindexEdges()` (a pure utility in `state.ts`) to update the edges' `sourceHandle` values in the drawn graph.
3. **It asks the backend** `REINDEX_HANDLES` (its `reindexHandles` call), which calls `repository.flowsCommands.reindexHandles()` to patch the stored edges.

The threshold logic: for insert (`direction=1`), indices `>= pivotIndex` shift up; for remove (`direction=-1`), indices `> pivotIndex` shift down.

Key files, in `packages/default-setup/src/features/flows/`:
- `fe/state.ts` — `reindexEdges()` and the `HANDLE.REINDEX` handler
- `be/system.ts` — the `REINDEX_HANDLES` ask
- `be/repository/index.ts` — the `reindexHandles` command, which is the SDK's `flowRepository.reindexHandles`

## Node height calculation

Node heights must match what the Vue components actually render. Mismatches cause tracks to overlap visually even when ELK positions are correct. Each descriptor's `getHeight` computes them, from the `NODE_DIMENSIONS` constants in `node-dimensions.ts` or, for a step type with a layout of its own, from that layout's.

| Node type | Height formula | Source |
|-----------|---------------|--------|
| Default | `nodeHeight` (50px) | `NODE_DIMENSIONS.default` |
| Switch | `max(50, 43 + branchCount × 26 + 10)` | `getHeight` in `switch/layout.ts` / `switch/node.vue` |
| Trigger (with exits) | `max(50, headerOffset + visualExitCount × 22 + 10)` | `triggerDescriptor` / `TriggerNode.vue` |
| Trigger (no exits) | `nodeHeight` (50px) | `triggerDescriptor` fallback |

For triggers:
- `headerOffset` = 43 + (29 if the node has an `eventType` or a `cronExpression`, else 0)
- `visualExitCount` = connected exit count + 1, because `TriggerNode.vue` always renders one extra exit slot beyond the last connected exit (`maxIndex + 2` in the Vue component)
- When `exitCount` is undefined (no connected exit edges), the trigger falls back to default height (50px)

### Getting node heights correctly

**Do not use `LAYOUT_CONFIG.nodeHeight` (50px) as a general node height.** It only applies to simple nodes with no dynamic content. Triggers and switches grow taller based on their exit/branch count, so using the fixed constant causes overlap bugs.

Instead:
- **Single node height** — call `getDescriptor(nodeType).getHeight(node, { exitCount })` to get the descriptor-based height.
- **Exit count from edges** — call `computeExitCount(nodeId, edges)` rather than inlining a regex loop.
- **Max bottom across all nodes** — call `computeMaxBottom(nodes, positions, edges)` rather than iterating manually. This handles exit-count derivation and descriptor dispatch internally.

All three utilities live in `node-dimensions.ts`.

## ELK configuration

Key layout options set on the root graph:

| Option | Value | Purpose |
|--------|-------|---------|
| `elk.algorithm` | `layered` | Layer-based left-to-right layout |
| `elk.direction` | `RIGHT` (or `DOWN`) | Flow direction |
| `elk.separateConnectedComponents` | `false` | Components are laid out manually, not by ELK's packer |
| `elk.portConstraints` | `FIXED_ORDER` | Ports stay in declared order |
| `elk.layered.nodePlacement.strategy` | `LINEAR_SEGMENTS` | Keeps chains straight |
| `elk.edgeRouting` | `SPLINES` | Curved edge routing |
