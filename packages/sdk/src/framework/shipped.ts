import type { FlowDefinition, PackStep } from '../define/flow.ts';
import type { StepDefinition } from '../define/step.ts';
import type { ParamSchema } from '../define/script.ts';
import { _boundBackendHost } from '../runtime/backend-port.ts';
import type { ScriptManifest } from './pack-manifest.ts';

/** The actions and prompts that the running packs ship, each under the id that flows name it by: `<pack>/<id>` */
export const getShippedScripts = (): ScriptManifest[] =>
  [..._boundBackendHost().packs.scripts()].map(([id, script]) => ({ ...script, id }));

/** The flows that the running packs ship, each by `<pack>/<id>` */
export const getShippedFlows = (): FlowDefinition[] => [..._boundBackendHost().packs.flows()].map(([id, flow]) => ({ ...flow, id }));

/** The kinds of step that the running packs add to flows, each by `<pack>/<name>` */
export const getShippedSteps = (): ReadonlyMap<PackStep['type'], StepDefinition> => _boundBackendHost().packs.steps();

/** The folder of the pages that each running pack ships, by the pack's id: nothing for one that ships none */
export const getShippedDocuments = (): ReadonlyMap<string, string | undefined> => _boundBackendHost().packs.documents();

/** What the running packs have flows start on, each by its name, with what it carries */
export const getFlowEvents = (): ReadonlyMap<string, ParamSchema> => _boundBackendHost().packs.flowEvents();
