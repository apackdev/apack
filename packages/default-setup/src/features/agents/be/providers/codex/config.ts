// The user's own configuration of Codex, which its app server reads and writes.
import { valueAt } from '../../key-path.ts';
import type { AgentConfig } from '../../provider.ts';
import { connect } from './app-server.ts';

export const codexConfig: AgentConfig = {
  folders: 'sandbox_workspace_write.writable_roots',

  async read(key, cwd) {
    const server = await connect();
    const { config } = await server.request('config/read', { includeLayers: false, ...(cwd !== undefined && { cwd }) });
    // It says `null` of what it knows and nobody has set
    return valueAt(config, key) ?? undefined;
  },

  async write(key, value) {
    const server = await connect();
    await server.request('config/value/write', { keyPath: key, value, mergeStrategy: 'replace' });
  },
};
