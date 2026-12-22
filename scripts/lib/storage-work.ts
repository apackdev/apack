/** A workload version fixes the fixtures and meaning of each count across engine revisions. */
export const STORAGE_WORK_VERSION = 1;
export type StorageWork = Record<string, Record<string, number>>;

const direct = ['page', 'list', 'search', 'notes', 'transcript', 'data', 'message', 'tab', 'start'];
const reads = [
  ...direct.flatMap(name => [1, 2].map(size => `direct.${name}-${size}`)),
  ...[0, 5, 40].map(size => `direct.message-tools-${size}`),
  ...[10, 40].map(size => `direct.blocks-${size}`),
];
const chat = ['open', 'second-window', 'load-more', 'append-text'].map(name => `chat.${name}`);
const tools = ['append', 'update'].flatMap(name => [10, 50, 100].map(size => `tools.${name}-${size}`));

function group(names: string[], metrics: string[]) {
  return names.map(name => [name, metrics] as const);
}

/** One schema for fresh measurements and imported reports. Missing work must never show up as free. */
export const STORAGE_CASES = new Map([
  ...group(reads, ['readCalls', 'readOps']),
  ...group(chat, ['views', 'subscriptions', 'deliveries', 'pageRuns', 'messageRuns', 'watchReads',
    'readCalls', 'readOps', 'units', 'writeOps']),
  ...group(tools, ['priorBatches', 'priorEntryIds', 'priorFieldJsonBytes', 'entryEdges', 'readCalls', 'units', 'writeOps']),
  ...group(['history.start'], ['starts', 'startsInsideAppUnit']),
]);

export function storageWork(samples: readonly StorageWork[]): StorageWork {
  const rows = new Map<string, Record<string, number>>();
  for (const sample of samples) {
    for (const [name, counts] of Object.entries(sample)) {
      if (rows.has(name)) throw new Error(`Duplicate storage workload: ${name}`);
      const metrics = STORAGE_CASES.get(name);
      if (!metrics) throw new Error(`Unexpected storage workload: ${name}`);
      for (const metric of metrics) {
        const count = counts[metric];
        if (count === undefined || !Number.isSafeInteger(count) || count < 0) throw new Error(`Invalid count for ${name}.${metric}`);
      }
      if (Object.keys(counts).length !== metrics.length) throw new Error(`Unexpected counter for ${name}`);
      rows.set(name, counts);
    }
  }
  const names = [...STORAGE_CASES.keys()];
  const missing = names.filter(name => !rows.has(name));
  if (missing.length) throw new Error(`Missing storage workloads: ${missing.join(', ')}`);
  return Object.fromEntries(names.map(name => [name, rows.get(name)!]));
}

export function storageDifferences(previous: { version: number; work: StorageWork }, current: StorageWork): string[] {
  if (previous.version !== STORAGE_WORK_VERSION) throw new Error('Storage workload versions differ');
  const baseline = storageWork([previous.work]);
  const changes: string[] = [];
  for (const [name, metrics] of STORAGE_CASES) {
    for (const metric of metrics) {
      const before = baseline[name]![metric];
      const after = current[name]![metric];
      if (before !== after) changes.push(`${name}.${metric}  ${before} → ${after}`);
    }
  }
  return changes;
}
