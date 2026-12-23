import { releaseOf, releaseUrl } from './external-packages.mjs';

/** The fixtures can survive an engine switch. A change in available observations starts a separate series. */
export const STORAGE_WORK_VERSION = 4;
export const STORAGE_INSTRUMENT = 'ears-v1';
export type StorageWork = Record<string, Record<string, number>>;
export interface StorageReport {
  version: number;
  instrument: string;
  at: string;
  revision: string;
  dirty: boolean;
  node: string;
  platform: string;
  arch: string;
  dependencies: Record<string, string>;
  work: StorageWork;
  readResponseBytes: Record<string, number>;
}

interface Workload {
  counts: string[];
  maxBytes?: number;
  tools?: number;
}

/** Every entry except history measures EARS reads. Bytes vary with generated metadata.
 * Ceilings allow headroom over the release baseline. They describe today's costs, including
 * quadratic work, and should fall with the production fixes. */
const common = ['readCalls', 'readOps', 'units', 'writeOps'];
const page = [...common, 'messageRows', 'selectedFields', 'visibleIds', 'overfetch'];
const tools = [...common, 'priorBatches', 'priorEntryIds', 'priorFieldJsonBytes', 'entryEdges'];
const chat = [...common, 'views', 'subscriptions', 'deliveries', 'pageRuns', 'messageRuns', 'watchReads'];
const cases = new Map<string, Workload>();
for (const size of [1, 2]) {
  cases.set(`direct.page-${size}`, { counts: page, maxBytes: 3072 });
  for (const name of ['list', 'search', 'notes', 'transcript', 'data', 'message', 'tab', 'start']) {
    cases.set(`direct.${name}-${size}`, { counts: common });
  }
}
for (const size of [0, 3, 4, 55]) cases.set(`direct.queue-${size}`, { counts: page, maxBytes: size <= 3 ? 3072 : 8192 });
for (const size of [0, 5, 40]) cases.set(`direct.message-tools-${size}`, { counts: common });
// Each message has two previews. Bound both readers even when they discard details before returning.
for (const size of [10, 40]) {
  for (const kind of ['blocks', 'data-blocks']) {
    cases.set(`direct.${kind}-${size}`, { counts: common, maxBytes: 1600 * size, tools: 2 * size });
  }
}
// Only a hover needs the separate 60 × 4 KiB payload. The message reads short summaries.
for (const phase of ['live', 'folded']) cases.set(`direct.${phase}-60`, { counts: common, maxBytes: 60 * 400, tools: 60 });
for (const name of ['open', 'second-window', 'load-more', 'append-text']) cases.set(`chat.${name}`, { counts: chat });
for (const n of [10, 50, 100]) {
  cases.set(`tools.append-${n}`, { counts: tools, maxBytes: 1024 * n + (440 * n * (n - 1)) / 2, tools: n });
  cases.set(`tools.update-${n}`, { counts: tools, maxBytes: 1500 });
  cases.set(`writer.open-${n}`, { counts: common, maxBytes: 1500 });
  cases.set(`writer.pause-${n}`, { counts: common, maxBytes: 3400 * n, tools: n });
  cases.set(`writer.duplicate-${n}`, { counts: common, maxBytes: 0 });
  cases.set(`writer.resume-${n}`, { counts: common, maxBytes: 200 * n * n, tools: n });
  cases.set(`writer.finalise-${n}`, { counts: common, maxBytes: 3000 * n, tools: n });
}
for (const [phase, maxBytes] of Object.entries({
  'append-31': 7000,
  'append-32': 21000,
  'append-33': 500,
  finalise: 700,
  turn: 135000,
}))
  cases.set(`text.${phase}`, { counts: common, maxBytes });
cases.set('history.start', { counts: ['starts', 'startsInsideAppUnit'] });
export const STORAGE_CASES: ReadonlyMap<string, Workload> = cases;

function count(value: number | undefined, label: string): asserts value is number {
  if (value === undefined || !Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid count for ${label}`);
}

/** Validate the same fields for both Vitest output and imported reports. Keep the raw
 * observation separate so random-length IDs can never cause a deterministic count delta. */
export function storageWork(samples: readonly StorageWork[]) {
  const rows = new Map<string, Record<string, number>>();
  for (const sample of samples) {
    for (const [name, values] of Object.entries(sample)) {
      if (rows.has(name)) throw new Error(`Duplicate storage workload: ${name}`);
      if (!cases.has(name)) throw new Error(`Unexpected storage workload: ${name}`);
      rows.set(name, values);
    }
  }
  const work: StorageWork = {};
  const readResponseBytes: Record<string, number> = {};
  for (const [name, { counts }] of cases) {
    const row = rows.get(name);
    if (!row) throw new Error(`Missing storage workload: ${name}`);
    const { readResponseBytes: bytes, ...exact } = row;
    for (const key of counts) count(exact[key], `${name}.${key}`);
    if (Object.keys(exact).length !== counts.length) throw new Error(`Unexpected counter for ${name}`);
    if (counts.includes('readCalls')) {
      if (exact.readCalls === 0 && (exact.readOps || exact.messageRows || exact.priorEntryIds || exact.entryEdges)) {
        throw new Error(`Read work without read calls for ${name}`);
      }
      count(bytes, `${name}.readResponseBytes`);
      if ((bytes === 0) !== (exact.readCalls === 0)) throw new Error(`Inconsistent read response bytes for ${name}`);
      readResponseBytes[name] = bytes;
    } else if (bytes !== undefined) throw new Error(`Unexpected bytes for ${name}`);
    work[name] = exact;
  }
  return { work, readResponseBytes };
}

export function readBudgets({ readResponseBytes }: StorageReport): string[] {
  const failures: string[] = [];
  for (const [name, { maxBytes }] of cases) {
    const bytes = readResponseBytes[name]!;
    if (maxBytes !== undefined && bytes > maxBytes) failures.push(`${name}: ${bytes} read response bytes exceed ${maxBytes}`);
  }
  return failures;
}

/** The native tarball is a platform-specific optional dependency of elmdb. */
export function verifyReleases({ dependencies, platform, arch }: Pick<StorageReport, 'dependencies' | 'platform' | 'arch'>) {
  const binding = Object.keys(dependencies).find((name) => name.startsWith('@elmdb/binding-'));
  const prefix = `@elmdb/binding-${platform}-${arch}`;
  const targets = platform === 'linux' ? [prefix + '-gnu', prefix + '-musl'] : [platform === 'win32' ? prefix + '-msvc' : prefix];
  if (!binding || !targets.includes(binding) || Object.keys(dependencies).length !== 4) {
    throw new Error(`Expected one matching elmdb binding for ${platform}-${arch}`);
  }
  const engine = releaseOf(dependencies.elmdb)?.commit;
  const state = releaseOf(dependencies['@apackdev/state'])?.commit;
  if (
    !engine
    || !state
    || dependencies.elmdb !== releaseUrl('elmdb', engine, 'elmdb')
    || dependencies['@elmdb/ears'] !== releaseUrl('elmdb', engine, '@elmdb/ears')
    || dependencies['@apackdev/state'] !== releaseUrl('apack-state', state, '@apackdev/state')
    || dependencies[binding] !== dependencies.elmdb.replace('/elmdb-', `/elmdb-${binding.slice('@elmdb/'.length)}-`)
  ) {
    throw new Error('Expected released State and matching elmdb, EARS and native binding releases');
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function validateReport(value: unknown): asserts value is StorageReport {
  if (!record(value) || value.version !== STORAGE_WORK_VERSION) throw new Error('Storage workload versions differ');
  if (value.instrument !== STORAGE_INSTRUMENT) throw new Error('Storage instruments differ');
  for (const key of ['at', 'revision', 'node', 'platform', 'arch']) {
    if (typeof value[key] !== 'string' || !value[key].trim()) throw new Error(`Invalid report ${key}`);
  }
  if (
    typeof value.dirty !== 'boolean'
    || !/^[0-9a-f]{40}$/.test(String(value.revision))
    || !Number.isFinite(Date.parse(String(value.at)))
    || !record(value.dependencies)
  )
    throw new Error('Invalid report metadata');
  const report = value as unknown as StorageReport;
  verifyReleases(report);
  if (!record(value.work) || !record(value.readResponseBytes)) throw new Error('Missing storage work or read observations');
  const sample: StorageWork = {};
  for (const [name, counts] of Object.entries(report.work)) {
    if (!record(counts) || 'readResponseBytes' in counts || !cases.has(name)) throw new Error(`Invalid workload: ${name}`);
    sample[name] = { ...counts };
  }
  for (const [name, bytes] of Object.entries(report.readResponseBytes)) {
    if (!Object.hasOwn(sample, name)) throw new Error(`Unexpected observation: ${name}`);
    sample[name]!.readResponseBytes = bytes;
  }
  storageWork([sample]);
}

/** Comparing releases is intentional. Make every difference in context visible. */
export function storageDifferences(previous: StorageReport, current: StorageReport): string[] {
  const changes: string[] = [];
  for (const key of ['revision', 'dirty', 'node', 'platform', 'arch'] as const) {
    if (previous[key] !== current[key]) changes.push(`${key}  ${previous[key]} → ${current[key]}`);
  }
  for (const key of new Set([...Object.keys(previous.dependencies), ...Object.keys(current.dependencies)])) {
    const before = previous.dependencies[key];
    const after = current.dependencies[key];
    if (before !== after) changes.push(`${key}  ${before ?? 'absent'} → ${after ?? 'absent'}`);
  }
  for (const [name, { counts }] of cases) {
    for (const metric of counts) {
      const before = previous.work[name]![metric];
      const after = current.work[name]![metric];
      if (before !== after) changes.push(`${name}.${metric}  ${before} → ${after}`);
    }
  }
  return changes;
}

export function byteTable(current: StorageReport, previous?: StorageReport) {
  const lines = ['Read response bytes (observed, ceiling where specified)'];
  for (const [name, { maxBytes, tools }] of cases) {
    const bytes = current.readResponseBytes[name];
    if (bytes === undefined) continue;
    const format = (value: number) => (tools ? `${value} (${(value / tools).toFixed(1)}/tool)` : String(value));
    const before = previous ? format(previous.readResponseBytes[name]!) + ' → ' : '';
    lines.push(`${name}  ${before}${format(bytes)}${maxBytes === undefined ? '' : '  ceiling ' + maxBytes}`);
  }
  return lines;
}
