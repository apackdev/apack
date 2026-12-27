// The run history's database for the specs that write nodes as a run left them, read them back and remove them
import type { EARS } from '@apackdev/sdk/ears';
import { openRunHistory } from '@apackdev/host/database';

/** The run history's database at `dir`, its nodes written whole, read and removed by id */
export function runHistoryAt(dir: string, options: { readOnly?: boolean } = {}) {
  const { engine, ears, close } = openRunHistory(dir, options);
  const node = (id: string) => id as EARS.EntityId;
  return {
    engine,
    put: ({ id, ...fields }: { id: string } & Record<string, unknown>) => void ears.create('RunNode', { ...fields, id: node(id) }),
    get: (id: string) => ears.get(node(id)),
    delete: (id: string) => ears.destroy(node(id)),
    close,
  };
}
