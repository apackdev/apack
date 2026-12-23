import type { ActionMeta } from '@apackdev/sdk/build';
import type { AppServices } from '@apackdev/sdk/services';

export const meta: ActionMeta = {
  label: '__LABEL__',
  description: '',
  category: '__CATEGORY__',
  input: {},
};

export async function action(params: Record<string, unknown>, services: AppServices) {
  // What it does. What it returns is the next step's to use
}
