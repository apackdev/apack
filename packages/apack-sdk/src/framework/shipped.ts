import type { FlowDefinition } from '../define/flow.ts';
import { _boundBackendHost } from '../runtime/backend-port.ts';
import type { ShippedScript } from './pack-manifest.ts';

/** The actions and prompts that the running packs ship, each under the id that flows name it by: `<pack>/<id>` */
export const getShippedScripts = (): ShippedScript[] => [..._boundBackendHost().packs.scripts()].map(([id, script]) => ({ ...script, id }));

/** The flows that the running packs ship, each by `<pack>/<id>` */
export const getShippedFlows = (): FlowDefinition[] => [..._boundBackendHost().packs.flows()].map(([id, flow]) => ({ ...flow, id }));
