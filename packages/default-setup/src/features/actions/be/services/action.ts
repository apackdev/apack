import { repository } from '#generated/repository.ts';
import type { ActionEntity } from '@apackdev/sdk';
import { servicesForAction } from '#generated/services.ts';
import { runActionCode } from '#extensions/steps/action/sandbox.ts';
import { errorMessage } from '@apackdev/sdk/utils/pure';

export class ActionService {
  findByLabel(label: string) {
    const allActions = repository.actionQueries.all();
    return allActions.find((action: ActionEntity) => action.label === label);
  }

  /** Runs action code; `label` names its logger (`action:<label>`) */
  async executeAction(
    actionFn: string,
    params: Record<string, unknown> = {},
    { label = 'inline' }: { label?: string } = {},
  ): Promise<unknown> {
    try {
      return await runActionCode(actionFn, { label, params, servicesForAction });
    } catch (error) {
      throw new Error(`Failed to execute action: ${errorMessage(error)}`, { cause: error });
    }
  }

  async executeIfFound(label: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const action = this.findByLabel(label);
    if (!action) {
      return undefined;
    }
    return this.executeAction(action.actionFn, params, { label: action.label });
  }
}

export const actionService = new ActionService();
