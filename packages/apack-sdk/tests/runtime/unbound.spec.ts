// The SDK reaches the app only through the runtime bound with bindHost: bound once, required by what goes over
// the app's bus or its services, and not by logging, which writes to the console without an app (tooling)
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { effectScope } from 'vue';
import { _createTestEngine, testRootEvents } from '../../src/testing/index.ts';
import { untypedQuery, untypedCreate } from '@apackdev/sdk/ears';
import { bindHost, unbindHost, boundHost, type HostRuntime } from '../../src/runtime/host-runtime.ts';
import { createRootEvents, _rootEvents } from '../../src/runtime/root-events.ts';
import { onConnected, untypedAsk, untypedBroadcast, untypedTell } from '../../src/events/index.ts';
import { createLogger, onLog, reportError } from '../../src/logger/index.ts';
import { getAppVersion } from '../../src/env/index.ts';
import { getDesignated, hasDesignation } from '../../src/designations/index.ts';
import { blockRegistry } from '../../src/blocks/registry.ts';
import { _contentWriterRegistry } from '../../src/content/writers.ts';
import { getSettingsCatalog, getShippedSteps, onPackCatalogChanged } from '../../src/framework/index.ts';
import { importCompiledContent, registeredContentKeys } from '../../src/utils/apply.ts';
import { useDslDeclarations } from '../../src/fe/pack-parts.ts';
import { textEditorExtensionsRegistry } from '../../src/fe/text-editor-extensions.ts';
import { testPacksView } from '../../src/testing/packs.ts';

const unused = () => {
  throw new Error('unused');
};
const engine = _createTestEngine({ entityTypes: ['Memo'] });
const runtime: HostRuntime = {
  transport: { rootEvents: createRootEvents() },
  ears: engine,
  packs: testPacksView(),
  appVersion: '1.2.3',
  services: {
    onboarding: { isComplete: unused, complete: unused },
    appData: { reset: unused, exportBackup: unused, importBackup: unused, readBackupSummary: unused },
    runHistory: {
      start: unused,
      finish: unused,
      update: unused,
      get: unused,
      findChildren: unused,
      tree: unused,
      findRuns: unused,
      stopActive: unused,
      prune: unused,
      watch: unused,
    },
    inference: {
      generateText: unused,
      streamText: unused,
      createAgent: unused,
      embed: unused,
      embedMany: unused,
      generateImage: unused,
      generateSpeech: unused,
      transcribe: unused,
      rerank: unused,
    },
    secrets: { status: unused, list: unused, select: unused, rename: unused, delete: unused, forPack: unused },
    terminal: { open: unused, adopt: unused, sessions: unused, rewind: unused, at: unused },
    settings: {
      get: unused,
      set: unused,
      reset: unused,
      getAll: unused,
      getSnapshot: unused,
      getOverrides: unused,
      enterRecovery: unused,
      getRecovery: unused,
      recover: unused,
      replaceAll: unused,
      resetAll: unused,
      whileReplacingData: unused,
      onChange: unused,
    },
  },
};

afterEach(() => {
  unbindHost();
  vi.restoreAllMocks();
});

describe('with no app bound', () => {
  it('throws, naming bindHost, for what needs the app', async () => {
    const needsApp: Array<[string, () => unknown]> = [
      ['untypedBroadcast', () => untypedBroadcast('memos', { type: 'MEMO_ADDED' })],
      ['untypedTell', () => untypedTell('memos', { type: 'ADD_MEMO' })],
      ['untypedAsk', () => untypedAsk('memos', 'count')],
      ['onConnected', () => onConnected(() => {})],
      ['onLog', () => onLog(() => {})],
      ['reportError', () => reportError({ error: new Error('boom'), source: 'memos' })],
      ['_rootEvents', () => _rootEvents()],
      ['getAppVersion', () => getAppVersion()],
      ['services.inference', () => boundHost().services.inference.generateText({ model: 'openai:gpt-5', prompt: 'hi' })],
      ['services.appData', () => boundHost().services.appData.reset()],
      ['services.onboarding', () => boundHost().services.onboarding.isComplete()],
      ['services.runHistory', () => boundHost().services.runHistory.findRuns()],
      ['services.secrets', () => boundHost().services.secrets.list()],
    ];
    for (const [name, use] of [
      ['untypedQuery', () => untypedQuery('Memo')],
      ['untypedCreate', () => untypedCreate('Memo')],
    ] as const) {
      expect(use, name).toThrow('No EARS engine is bound');
    }
    for (const [name, use] of needsApp) expect(use, name).toThrow('bindHost');
  });

  it('throws, naming bindHost (or bindFeHost in the frontend), for what packs registered', () => {
    const contentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unbound-content-'));
    fs.writeFileSync(path.join(contentDir, 'content.json'), JSON.stringify({ version: 1, packId: 'memo-pack', entries: [] }));
    onTestFinished(() => fs.rmSync(contentDir, { recursive: true, force: true }));
    const lookups: Array<[string, () => unknown]> = [
      ['getDesignated', () => getDesignated('agents')],
      ['hasDesignation', () => hasDesignation('agents')],
    ];
    for (const [name, use] of lookups) {
      expect(use, name).toThrow(/bindHost\(runtime\).*\(the renderer with bindFeHost\(runtime\)\)/);
    }
    const backendLookups: Array<[string, () => unknown]> = [
      ['getShippedSteps', () => getShippedSteps()],
      ['blockRegistry.get', () => blockRegistry.get('choice')],
      ['blockRegistry.all', () => blockRegistry.all()],
      ['_contentWriterRegistry.get', () => _contentWriterRegistry.get('Memo')],
      ['importCompiledContent', () => importCompiledContent({ compiledDir: contentDir })],
      ['registeredContentKeys', () => registeredContentKeys('memo-pack')],
      ['getSettingsCatalog', () => getSettingsCatalog()],
      ['onPackCatalogChanged', () => onPackCatalogChanged(() => {})],
    ];
    for (const [name, use] of backendLookups) expect(use, name).toThrow('bindHost(runtime)');
    for (const [name, use] of [
      ['useDslDeclarations', () => effectScope().run(() => useDslDeclarations())],
      ['textEditorExtensionsRegistry.getAll', () => textEditorExtensionsRegistry.getAll()],
    ] as const) {
      expect(use, name).toThrow('bindFeHost(runtime)');
    }
  });

  it('logs to the console, redacted', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    createLogger('installed-packs').info('Installed', { pack: 'memos' });
    createLogger().error('key sk-proj-abcdef1234567890 rejected');
    expect(info.mock.calls).toEqual([['[installed-packs]', 'Installed', { pack: 'memos' }]]);
    expect(error.mock.calls).toEqual([['key [redacted] rejected']]);
  });
});

describe('bindHost', () => {
  it('binds one app at a time: binding another while it runs throws', () => {
    bindHost(runtime);
    expect(getAppVersion()).toBe('1.2.3');
    expect(() => bindHost(runtime)).toThrow('already bound');
  });

  it('keeps an app that has stopped bound, for what still reports, logs or sends, until the next takes its place', () => {
    const stopped = bindHost({ ...runtime, transport: { rootEvents: testRootEvents } });
    stopped();

    const reported: unknown[] = [];
    onTestFinished(testRootEvents.onOutgoing(({ event }) => void reported.push(event)));
    reportError({ error: new Error('its work was cut short'), source: 'memos' });
    createLogger('memos').warn('late');
    untypedTell('memos', { type: 'ADD_MEMO' });
    expect(reported).toEqual([expect.objectContaining({ type: 'SYSTEM_ERROR', message: 'its work was cut short' })]);

    bindHost({ ...runtime, appVersion: '2.0.0' });
    expect(getAppVersion()).toBe('2.0.0');
    // The first one's word that it has stopped is about itself
    stopped();
    expect(() => bindHost(runtime)).toThrow('already bound');
  });

  it("binds the app's engine for the SDK's engine operations, until unbound", () => {
    bindHost(runtime);
    const id = untypedCreate('Memo').set('title', 'bound').id();
    expect(engine.query.ids(id).pickOne()).toMatchObject({ title: 'bound' });
    expect(untypedQuery('Memo').ids()).toEqual([id]);
    unbindHost();
    expect(() => untypedQuery('Memo')).toThrow('No EARS engine is bound');
  });

  it("reads the bound app's services on each call", () => {
    bindHost(runtime);
    expect(() => boundHost().services.secrets.list()).toThrow('unused');
  });
});
