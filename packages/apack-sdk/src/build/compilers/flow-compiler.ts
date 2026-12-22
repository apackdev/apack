/**
 * Flow DSL Compiler
 *
 * Transforms track-based DSL format into EARS database format.
 * Each track creates a trigger node + sequential step nodes.
 * Branching is handled generically via StepBuildFacet.branches().
 */

import { EARS } from '../../types/entities.ts';
import { isFlowConfig, resolveTracks, type DSLStepNode, type FlowDSL, type Track } from './flow-types.ts';
import { SDK_ROLES } from '../../types/sdk-entities.ts';
import type { CompilerContext } from './flow-entities.ts';
import type { StepDefinition } from '../../steps/index.ts';
import { stepLookup, type StepLookup } from './step-lookup.ts';

export type { CompilerContext };

type Relation = { source: string; kind: string; target: string; info?: object };

interface StepResult {
  entity: object;
  relations: Relation[];
}

interface FlowCompileCtx {
  steps: StepLookup;
  flowId: string;
  flowName: string;
  ts: number;
  ctx: CompilerContext;
  globalLabelMap: Map<string, string>;
  inlineStepIds: Map<string, string>;
}

export interface CompiledRows {
  entity: object[];
  relation: Relation[];
  role: Array<{ entityId: string; role: string }>;
}

interface CompileOptions {
  actions?: Map<string, string>;
  prompts?: Map<string, string>;
  /** Flows already in the database, by label, for steps naming a flow the DSL doesn't define (a subflow) */
  flows?: Map<string, string>;
  /** The step definitions to compile with; the registered packs' by default */
  steps?: readonly StepDefinition[];
}

/*─────────────────────────────────────────────────────────────────
 * ID Generation
 *─────────────────────────────────────────────────────────────────*/

function generateId(prefix: string, label: string): string {
  const sanitized = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);

  const hash = simpleHash(label).toString(36).slice(0, 6);
  return `${prefix}-${sanitized}-${hash}`;
}

function simpleHash(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash);
}

/*─────────────────────────────────────────────────────────────────
 * Inline Branch Helpers (generic via StepBuildFacet.branches)
 *─────────────────────────────────────────────────────────────────*/

function registerInlineSteps(
  lookup: StepLookup,
  steps: DSLStepNode[],
  flowName: string,
  pathPrefix: string,
  globalLabelMap: Map<string, string>,
  inlineStepIds: Map<string, string>,
): void {
  for (let si = 0; si < steps.length; si++) {
    const step = steps[si];
    const label = getStepLabel(lookup, step, si);
    const key = `${pathPrefix}-i${si}`;
    const id = generateId(EARS.Entity.Node, `${flowName}-${label}-${key}`);
    inlineStepIds.set(key, id);

    if (step.label) {
      globalLabelMap.set(step.label, id);
    }

    registerBranchStepIds(lookup, step, flowName, key, globalLabelMap, inlineStepIds);
  }
}

function registerBranchStepIds(
  lookup: StepLookup,
  step: DSLStepNode,
  flowName: string,
  pathPrefix: string,
  globalLabelMap: Map<string, string>,
  inlineStepIds: Map<string, string>,
): void {
  const build = lookup.getBuild(step.type);
  const branchList = build?.branches?.(step as Record<string, unknown>);
  if (!branchList?.length) return;

  for (const branch of branchList) {
    registerInlineSteps(lookup, branch.steps as DSLStepNode[], flowName, `${pathPrefix}-${branch.key}`, globalLabelMap, inlineStepIds);
  }
}

/*─────────────────────────────────────────────────────────────────
 * Unified Step List Compiler
 *─────────────────────────────────────────────────────────────────*/

function compileStepList(
  steps: DSLStepNode[],
  stepIds: string[],
  stepKeys: string[],
  fCtx: FlowCompileCtx,
  out: { entities: object[]; relations: Relation[] },
  continuationId?: string,
): void {
  for (let si = 0; si < steps.length; si++) {
    const step = steps[si];
    const stepId = stepIds[si];

    const { entity, relations } = compileStep(fCtx.steps, step, stepId, fCtx.ts, fCtx.ctx);
    out.entities.push(entity);
    out.relations.push(...relations);

    out.relations.push({
      source: fCtx.flowId,
      kind: EARS.RelKind.CONTAINS,
      target: stepId,
    });
  }

  for (let si = 0; si < steps.length; si++) {
    const step = steps[si];
    const stepId = stepIds[si];

    const build = fCtx.steps.getBuild(step.type);
    const branchList = build?.branches?.(step as Record<string, unknown>);
    if (branchList?.length) {
      const switchContinuation = si < stepIds.length - 1 ? stepIds[si + 1] : continuationId;
      wireBranchEdges(step, branchList, stepId, stepKeys[si], fCtx, out, switchContinuation);
      continue;
    }

    if (step.next) {
      const targetId = fCtx.globalLabelMap.get(step.next as string);
      if (targetId) {
        out.relations.push({
          source: stepId,
          kind: EARS.RelKind.TRANSITIONS_TO,
          target: targetId,
        });
      }
      continue;
    }

    if (si < stepIds.length - 1) {
      out.relations.push({
        source: stepId,
        kind: EARS.RelKind.TRANSITIONS_TO,
        target: stepIds[si + 1],
      });
    } else if (continuationId) {
      out.relations.push({
        source: stepId,
        kind: EARS.RelKind.TRANSITIONS_TO,
        target: continuationId,
      });
    }
  }
}

function wireBranchEdges(
  _step: DSLStepNode,
  branchList: { key: string; steps: Record<string, unknown>[] }[],
  stepId: string,
  stepKey: string,
  fCtx: FlowCompileCtx,
  out: { entities: object[]; relations: Relation[] },
  continuationId?: string,
): void {
  for (let bi = 0; bi < branchList.length; bi++) {
    const branch = branchList[bi];
    if (!branch.steps.length) continue;

    const branchPrefix = `${stepKey}-${branch.key}`;
    const firstInlineId = fCtx.inlineStepIds.get(`${branchPrefix}-i0`)!;

    out.relations.push({
      source: stepId,
      kind: EARS.RelKind.TRANSITIONS_TO,
      target: firstInlineId,
      info: { sourceHandle: `branch-${bi}` },
    });

    const inlineIds = branch.steps.map((_, si) => fCtx.inlineStepIds.get(`${branchPrefix}-i${si}`)!);
    const inlineKeys = branch.steps.map((_, si) => `${branchPrefix}-i${si}`);
    compileStepList(branch.steps as DSLStepNode[], inlineIds, inlineKeys, fCtx, out, continuationId);
  }
}

/*─────────────────────────────────────────────────────────────────
 * Main Compiler
 *─────────────────────────────────────────────────────────────────*/

export function compile(dsl: FlowDSL, options: CompileOptions = {}): CompiledRows {
  const ts = Date.now();

  const entities: object[] = [];
  const relations: Relation[] = [];
  const roles: Array<{ entityId: string; role: string }> = [];

  const steps = stepLookup(options.steps);
  const ctx: CompilerContext = {
    actions: options.actions || new Map(),
    prompts: options.prompts || new Map(),
    flows: new Map(options.flows),
  };

  for (const flowName of Object.keys(dsl)) {
    const flowId = generateId(EARS.Entity.Flow, flowName);
    ctx.flows.set(flowName, flowId);
  }

  for (const [flowName, entry] of Object.entries(dsl)) {
    const tracks = resolveTracks(entry);
    const flowId = ctx.flows.get(flowName)!;
    const { flowEntity, nodeEntities, flowRelations, flowRoles } = compileFlow(
      steps,
      flowName,
      tracks,
      flowId,
      ts,
      ctx,
    );

    const contentHash = isFlowConfig(entry) ? entry.contentHash : undefined;
    entities.push(contentHash ? { ...flowEntity, contentHash } : flowEntity);
    entities.push(...nodeEntities);
    relations.push(...flowRelations);
    roles.push(...flowRoles);

    if (isFlowConfig(entry) && entry.root) {
      roles.push({ entityId: flowId, role: SDK_ROLES.ROOT_FLOW });
    }
  }

  return { entity: entities, relation: relations, role: roles };
}

function compileFlow(
  steps: StepLookup,
  flowName: string,
  tracks: Track[],
  flowId: string,
  ts: number,
  ctx: CompilerContext,
): {
  flowEntity: object;
  nodeEntities: object[];
  flowRelations: Relation[];
  flowRoles: Array<{ entityId: string; role: string }>;
} {
  // No short code: the engine numbers a flow when it is created, as it numbers every Flow
  const flowEntity = {
    id: flowId,
    entityType: EARS.Entity.Flow,
    label: flowName,
    flowType: 'workflow',
    createdAt: ts,
  };

  const nodeEntities: object[] = [];
  const flowRelations: Relation[] = [];
  const flowRoles: Array<{ entityId: string; role: string }> = [];

  const globalLabelMap = new Map<string, string>();
  const inlineStepIds = new Map<string, string>();

  for (let trackIdx = 0; trackIdx < tracks.length; trackIdx++) {
    const track = tracks[trackIdx];
    const listenerLabel = resolveTrackLabel(steps, track, trackIdx);
    const listenerId = generateId(EARS.Entity.Node, `${flowName}-${listenerLabel}-t${trackIdx}`);
    globalLabelMap.set(listenerLabel, listenerId);

    for (let exitIdx = 0; exitIdx < track.exits.length; exitIdx++) {
      const exitSteps = track.exits[exitIdx];
      for (let stepIdx = 0; stepIdx < exitSteps.length; stepIdx++) {
        const step = exitSteps[stepIdx];
        const stepLabel = getStepLabel(steps, step, stepIdx);
        const stepId = generateId(EARS.Entity.Node, `${flowName}-${stepLabel}-t${trackIdx}-e${exitIdx}-s${stepIdx}`);
        if (globalLabelMap.has(stepLabel)) {
          throw new Error(`Duplicate step label "${stepLabel}" in flow "${flowName}" (track ${trackIdx}, exit ${exitIdx}, step ${stepIdx}). Use explicit labels to disambiguate.`);
        }
        globalLabelMap.set(stepLabel, stepId);

        registerBranchStepIds(steps, step, flowName, `t${trackIdx}-e${exitIdx}-s${stepIdx}`, globalLabelMap, inlineStepIds);
      }
    }
  }

  const fCtx: FlowCompileCtx = { steps, flowId, flowName, ts, ctx, globalLabelMap, inlineStepIds };

  for (let trackIdx = 0; trackIdx < tracks.length; trackIdx++) {
    const track = tracks[trackIdx];
    const isFirstTrack = trackIdx === 0;

    const { listenerEntity, trackRoles } = compileTrack(
      track,
      trackIdx,
      isFirstTrack,
      fCtx,
      nodeEntities,
      flowRelations,
    );

    nodeEntities.push(listenerEntity);
    flowRoles.push(...trackRoles);
  }

  return { flowEntity, nodeEntities, flowRelations, flowRoles };
}

function resolveTrackLabel(steps: StepLookup, track: Track, trackIdx: number): string {
  if (track.label) return track.label;
  if (track.event) return track.event;
  const triggerDef = resolveTriggerFromTrack(steps, track);
  const prefix = triggerDef?.node?.label || triggerDef?.type || 'Trigger';
  return `${prefix} ${trackIdx}`;
}

function resolveTriggerFromTrack(steps: StepLookup, track: Track): StepDefinition | null {
  for (const def of steps.triggers()) {
    if (def.trigger?.trackField && track[def.trigger.trackField] !== undefined) {
      return def;
    }
  }
  return null;
}

function compileTrack(
  track: Track,
  trackIdx: number,
  isFirstTrack: boolean,
  fCtx: FlowCompileCtx,
  nodeEntities: object[],
  trackRelations: Relation[],
): {
  listenerEntity: object;
  trackRoles: Array<{ entityId: string; role: string }>;
} {
  const trackRoles: Array<{ entityId: string; role: string }> = [];

  const triggerDef = resolveTriggerFromTrack(fCtx.steps, track);
  if (!triggerDef?.trigger) {
    const knownFields = fCtx.steps.triggers().map(d => `"${d.trigger!.trackField}"`).join(', ');
    throw new Error(`No trigger definition found for track ${trackIdx} in flow "${fCtx.flowName}". Track must have a recognized trigger field (${knownFields}).`);
  }
  const listenerLabel = resolveTrackLabel(fCtx.steps, track, trackIdx);
  const listenerId = fCtx.globalLabelMap.get(listenerLabel)!;
  const trackKey = `${fCtx.flowName}:track:${trackIdx}`;

  const trackData = { ...track, isFirstTrack } as unknown as Record<string, unknown>;
  const listenerEntity = triggerDef.trigger.compile(trackData, listenerId, fCtx.ts, trackKey);

  trackRelations.push({
    source: fCtx.flowId,
    kind: EARS.RelKind.CONTAINS,
    target: listenerId,
  });

  if (isFirstTrack && triggerDef?.type === 'listener') {
    trackRoles.push({ entityId: listenerId, role: SDK_ROLES.ENTRY_EVENT });
  }

  const out = { entities: nodeEntities, relations: trackRelations };
  for (let exitIdx = 0; exitIdx < track.exits.length; exitIdx++) {
    const exitSteps = track.exits[exitIdx];
    if (exitSteps.length === 0) continue;

    const exitStepIds: string[] = [];
    const exitStepKeys: string[] = [];
    for (let si = 0; si < exitSteps.length; si++) {
      const stepLabel = getStepLabel(fCtx.steps, exitSteps[si], si);
      exitStepIds.push(fCtx.globalLabelMap.get(stepLabel)!);
      exitStepKeys.push(`t${trackIdx}-e${exitIdx}-s${si}`);
    }

    compileStepList(exitSteps, exitStepIds, exitStepKeys, fCtx, out);

    trackRelations.push({
      source: listenerId,
      kind: EARS.RelKind.TRANSITIONS_TO,
      target: exitStepIds[0],
      info: { sourceHandle: `exit-${exitIdx}` },
    });
  }

  return { listenerEntity, trackRoles };
}

function getStepLabel(steps: StepLookup, step: DSLStepNode, index: number): string {
  if (step.label) return step.label;
  const build = steps.getBuild(step.type);
  if (build) return build.getLabel(step as unknown as Record<string, unknown>, index);
  return `Step ${index}`;
}

function compileStep(steps: StepLookup, step: DSLStepNode, stepId: string, ts: number, ctx: CompilerContext): StepResult {
  const build = steps.getBuild(step.type);
  if (!build) throw new Error(`No step definition registered for type "${step.type}"`);
  return build.compile(step as unknown as Record<string, unknown>, stepId, ts, ctx) as StepResult;
}

export default compile;
