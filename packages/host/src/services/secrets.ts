// services.secrets: the user's API keys as metadata, and each pack's own secrets (values stay in the host store; see ../secrets)
import type { SecretsAdmin } from '@apackdev/sdk/services';
import { secretsStore } from '../secrets/index.ts';
import type { SecretsStore } from '../secrets/store.ts';

/** The service over a store: the user's keys, and each pack's own secrets by the pack's id */
export function createSecretsService(store: SecretsStore): SecretsAdmin {
  return {
    status: () => store.status(),
    list: () => store.list(),
    select: (id) => store.select(id),
    rename: (id, label) => store.rename(id, label),
    delete: (id) => store.delete(id),
    forPack: (packId) => ({
      get: (name) => store.getOwned(packId, name),
      set: (name, value) => store.setOwned(packId, name, value),
      delete: (name) => store.deleteOwned(packId, name),
    }),
  };
}

export const secrets: SecretsAdmin = createSecretsService(secretsStore);
